// Third Avenue's optional linear, coherent primary. The offline table
// stores the velocity potential, so the surface, moving slope and foil
// flow use one frequency and one set of horizontal modes.
use crate::{cos, sin};

const MAX: usize = 11;
const DEG: usize = 13;
const K0: f64 = 0.25674117796307533;
const QX: f64 = 0.025;
const CURRENT: f64 = 0.2572222222222222;
const OMEGA: f64 = core::f64::consts::FRAC_PI_2 + CURRENT * K0;
const G: f64 = 9.81;
const DZ: f64 = 0.75;
const START: f64 = -360.;
const INNER: f64 = 150.;
const EDGE: f64 = 315.;
const SPAN: f64 = EDGE - INNER;
const R_MIN: f64 = -0.165;
const ROWS: usize = 961;
const BYTES: usize = ROWS * (DEG + 1) * MAX * 8;
static mut TABLE: [u8; BYTES] = [0; BYTES];
static mut LOADED: u32 = 0;
static mut MODE: u32 = 0;

#[no_mangle]
pub extern "C" fn open_ripple_table() -> usize {
    core::ptr::addr_of_mut!(TABLE) as usize
}

#[no_mangle]
pub extern "C" fn open_ripple_loaded(mode: u32, length: usize) -> bool {
    let expected = match mode {
        1 => BYTES / MAX,
        2 => BYTES,
        _ => return false,
    };
    if length != expected {
        return false;
    }
    unsafe { LOADED = mode };
    true
}

#[no_mangle]
pub extern "C" fn open_ripple(mode: u32) {
    unsafe { MODE = if LOADED == mode { mode } else { 0 } };
}

fn coefficients(modes: usize, surface: bool) -> &'static [u8] {
    let offset = if surface { ROWS * DEG * modes * 8 } else { 0 };
    let count = ROWS * modes * 8 * if surface { 1 } else { DEG };
    // Loaded once before a ride and never changed inside an evaluation.
    unsafe {
        core::slice::from_raw_parts(core::ptr::addr_of!(TABLE).cast::<u8>().add(offset), count)
    }
}

pub fn enabled() -> bool {
    unsafe { MODE != 0 }
}

#[derive(Clone, Copy, Default)]
pub(crate) struct Pair(pub f64, pub f64);
impl Pair {
    #[inline(always)]
    fn real(self, phase: Pair) -> f64 {
        self.0 * phase.0 - self.1 * phase.1
    }
    #[inline(always)]
    fn im(self, phase: Pair) -> f64 {
        self.0 * phase.1 + self.1 * phase.0
    }
    #[inline(always)]
    fn times(self, phase: Pair) -> Pair {
        Pair(self.real(phase), self.im(phase))
    }
    #[inline(always)]
    fn add(&mut self, strength: f64, next: Pair) {
        self.0 += strength * next.0;
        self.1 += strength * next.1;
    }
}

#[derive(Clone, Copy, Default)]
pub(crate) struct Axis {
    pub harmonics: [Pair; MAX],
    modes: usize,
    first: f64,
}
impl Axis {
    pub fn new(x: f64) -> Self {
        let modes = if unsafe { MODE } == 1 { 1 } else { MAX };
        let first = K0 - ((modes - 1) / 2) as f64 * QX;
        let mut harmonics = [Pair::default(); MAX];
        let a = first * x;
        let b = QX * x;
        let mut u = Pair(cos(a), sin(a));
        let shift = Pair(cos(b), sin(b));
        for v in &mut harmonics[..modes] {
            *v = u;
            u = u.times(shift);
        }
        Self {
            harmonics,
            modes,
            first,
        }
    }
}

pub(crate) fn clock(t: f64) -> Pair {
    let p = -OMEGA * t;
    Pair(cos(p), sin(p))
}

#[derive(Clone, Copy, Default)]
pub(crate) struct Blend {
    pub a: f64,
    pub dz: f64,
    pub dzz: f64,
}
#[derive(Clone, Copy)]
pub(crate) struct Row {
    pub blend: Blend,
    j: usize,
    w: [f64; 4],
    dz: [f64; 4],
    dzz: [f64; 4],
    mean: bool,
}
impl Row {
    pub fn at(z: f64) -> Option<Self> {
        let mode = unsafe { MODE };
        let r = z.abs();
        if mode == 0 || r >= EDGE {
            return None;
        }
        let mut blend = Blend {
            a: 1.,
            dz: 0.,
            dzz: 0.,
        };
        if r > INNER {
            let t = (r - INNER) / SPAN;
            let q = 1. - t;
            blend.a = 1. - t * t * t * (10. + t * (6. * t - 15.));
            blend.dz = -30. * t * t * q * q / SPAN * z.signum();
            blend.dzz = -60. * t * q * (1. - 2. * t) / (SPAN * SPAN);
        }
        let f = (z - START) / DZ;
        let n = f as usize;
        let s = f - n as f64;
        let q = 1. - s;
        let w = [
            q * q * q / 6.,
            (4. - 6. * s * s + 3. * s * s * s) / 6.,
            (4. - 6. * q * q + 3. * q * q * q) / 6.,
            s * s * s / 6.,
        ];
        // Standard cardinal cubic controls at stations n-1..n+2.
        let d = 1. / DZ;
        let dz = [
            -0.5 * q * q * d,
            (1.5 * s * s - 2. * s) * d,
            (2. * q - 1.5 * q * q) * d,
            0.5 * s * s * d,
        ];
        let dzz = [q, 3. * s - 2., 1. - 3. * s, s].map(|v| v * d * d);
        Some(Self {
            blend,
            j: n - 1,
            w,
            dz,
            dzz,
            mean: mode == 1,
        })
    }

    #[inline(always)]
    fn modes(self) -> usize {
        if self.mean {
            1
        } else {
            MAX
        }
    }

    #[inline(always)]
    fn coefficient<const DERIV: usize>(
        self,
        data: &[u8],
        step: usize,
        index: usize,
    ) -> [Pair; DERIV] {
        let mut out = [Pair::default(); DERIV];
        for i in 0..4 {
            let p = ((self.j + i) * step + index) * 8;
            // The admitted |z| bound is inside the full table. The byte
            // format is explicitly little-endian Float32 complex pairs.
            let re = f32::from_le_bytes(data[p..p + 4].try_into().unwrap()) as f64;
            let im = f32::from_le_bytes(data[p + 4..p + 8].try_into().unwrap()) as f64;
            let v = Pair(re, im);
            out[0].add(self.w[i], v);
            if DERIV > 1 {
                out[1].add(self.dz[i], v);
            }
            if DERIV > 2 {
                out[2].add(self.dzz[i], v);
            }
        }
        out
    }

    pub fn mesh(self, time: Pair) -> MeshRow {
        let mut out = MeshRow::default();
        let modes = self.modes();
        let data = coefficients(self.modes(), true);
        let first = K0 - ((modes - 1) / 2) as f64 * QX;
        for i in 0..modes {
            let k = first + i as f64 * QX;
            let sigma = OMEGA - CURRENT * k;
            let [p] = self.coefficient::<1>(data, modes, i);
            let p = p.times(time);
            let height = self.blend.a * sigma / G;
            out.height[i] = Pair(-height * p.1, height * p.0);
            out.acc[i] = sigma * sigma / G;
        }
        out.blend = self.blend.a;
        out
    }

    pub fn surface(self, axis: Axis, time: Pair, vx: f64, vz: f64) -> Surface {
        let mut out = Surface::default();
        let data = coefficients(self.modes(), true);
        let b = self.blend;
        for i in 0..axis.modes {
            let k = axis.first + i as f64 * QX;
            let sigma = OMEGA - CURRENT * k;
            let phase = axis.harmonics[i].times(time);
            let [p, pz, pzz] = self.coefficient::<3>(data, axis.modes, i);
            let (pr, pi) = (p.real(phase), p.im(phase));
            let (zr, zi) = (pz.real(phase), pz.im(phase));
            let h = -sigma / G * pi;
            let hi = sigma / G * pr;
            let hz = -sigma / G * zi;
            let hzi = sigma / G * zr;
            let hzz = -sigma / G * pzz.im(phase);
            let r = k * vx - OMEGA;
            let along = hz * vz - hi * r;
            out.height += b.a * h;
            out.dx -= b.a * k * hi;
            out.dz += b.a * hz + b.dz * h;
            out.dt += b.a * OMEGA * hi;
            out.bias += b.a * (hzz * vz * vz - 2. * hzi * vz * r - h * r * r)
                + 2. * b.dz * vz * along
                + b.dzz * vz * vz * h;
            out.acc += b.a * h * sigma * sigma / G;
            out.u -= b.a * k * pi;
            out.v += b.a * zr + b.dz * pr;
            out.w += b.a * sigma * sigma / G * pr;
        }
        out
    }

    pub fn interior(self, axis: Axis, time: Pair, z: f64, depth: f64, bed: f64) -> Flow {
        let mut out = Flow::default();
        let t = ((z - 12.) / 78.).clamp(0., 1.);
        let h = 4.9 + 4. * t * t * (3. - 2. * t);
        let hz = 24. * t * (1. - t) / 78.;
        let scaled = 2. / ((1. - R_MIN) * h);
        let normal = 2. * (1. - depth / h) / (1. - R_MIN) - (1. + R_MIN) / (1. - R_MIN);
        let bottom = 2. * (1. - bed / h) / (1. - R_MIN) - (1. + R_MIN) / (1. - R_MIN);
        let (basis, deriv) = basis(normal);
        let (_, bed_deriv) = self::basis(bottom);
        let dsz = scaled * depth * hz / h;
        let data = coefficients(self.modes(), false);
        let b = self.blend;
        for i in 0..axis.modes {
            let mut p = Pair::default();
            let mut py = Pair::default();
            let mut pz = Pair::default();
            let mut bottom_y = Pair::default();
            for k in 0..DEG {
                let [v, vz] = self.coefficient::<2>(data, axis.modes * DEG, k * axis.modes + i);
                p.add(basis[k], v);
                py.add(deriv[k], v);
                pz.add(basis[k], vz);
                bottom_y.add(bed_deriv[k], v);
            }
            let phase = axis.harmonics[i].times(time);
            let px = axis.first + i as f64 * QX;
            let y = py.real(phase);
            out.u -= b.a * px * p.im(phase);
            out.v += b.a * (pz.real(phase) + dsz * y) + b.dz * p.real(phase);
            out.w += b.a * scaled * y;
            out.bed_w += b.a * scaled * bottom_y.real(phase);
        }
        out
    }
}

fn basis(x: f64) -> ([f64; DEG], [f64; DEG]) {
    let mut v = [0.; DEG];
    let mut d = [0.; DEG];
    v[0] = 1.;
    v[1] = x;
    d[1] = 1.;
    for i in 2..DEG {
        v[i] = 2. * x * v[i - 1] - v[i - 2];
        d[i] = 2. * v[i - 1] + 2. * x * d[i - 1] - d[i - 2];
    }
    (v, d)
}

#[derive(Clone, Copy, Default)]
pub(crate) struct MeshRow {
    height: [Pair; MAX],
    acc: [f64; MAX],
    pub blend: f64,
}
impl MeshRow {
    #[inline(always)]
    pub fn height(&self, axis: &Axis) -> (f64, f64) {
        let mut y = 0.;
        let mut acc = 0.;
        for i in 0..axis.modes {
            let a = self.height[i].real(axis.harmonics[i]);
            y += a;
            acc += a * self.acc[i];
        }
        (y, acc)
    }
}
#[derive(Clone, Copy, Default)]
pub(crate) struct Surface {
    pub height: f64,
    pub dx: f64,
    pub dz: f64,
    pub dt: f64,
    pub bias: f64,
    pub acc: f64,
    pub u: f64,
    pub v: f64,
    pub w: f64,
}
#[derive(Clone, Copy, Default)]
pub(crate) struct Flow {
    pub u: f64,
    pub w: f64,
    pub v: f64,
    pub bed_w: f64,
}
