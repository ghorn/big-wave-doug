// Directional wave trains. conditions.js computes the spectrum when the
// weather changes. Hull probes, the foil and the visible grid all sample it
// in world coordinates with the same phase order and moving current.
use crate::{cos, hypot, pow, sin};
use core::ptr::{addr_of, addr_of_mut};

const TERMS: usize = 6;
const HALF: usize = 57;
const N: usize = 2 * HALF + 1;
const LEN: usize = N * N;
type Spectrum = [[f64; 8]; TERMS];
static mut SPECTRUM: Spectrum = [[0.; 8]; TERMS];
static mut RESULT: [f64; 12] = [0.; 12];
static mut GATE: bool = false;
static mut ONSET: f64 = 0.23;
#[no_mangle]
pub extern "C" fn open_weather(onset: f64, gate: bool) {
    unsafe {
        ONSET = onset;
        GATE = gate;
    }
}
// Dimensionless downward crest acceleration, relative to gravity.
// A tuned proxy for local whitecapping, not a plunging breaker.
#[inline(always)]
fn spill(acc: f64) -> f64 {
    let u = ((acc - unsafe { ONSET }) / 0.16).clamp(0., 1.);
    u * u * (3. - 2. * u)
}
// Deep-water second harmonic 1/2 ka² cos(2p) per train. Its phase
// derivative and acceleration have multipliers of two and four.
#[inline(always)]
fn component(c: &[f64; 8], h: f64) -> (f64, f64, f64) {
    let k = c[5] * c[5] / 9.81;
    let bound = k * (h * h - 0.5 * c[0] * c[0]);
    (h + bound, 1. + 2. * k * h, h + 4. * bound)
}
static mut GRID: Grid = Grid {
    coord: [0.; N],
    fade: [0.; LEN],
    pos: [[0.; 3]; LEN],
    slope: [[0.; 3]; LEN],
};
struct Grid {
    coord: [f32; N],
    fade: [f32; LEN],
    pos: [[f32; 3]; LEN],
    slope: [[f32; 3]; LEN],
}
#[no_mangle]
pub extern "C" fn open_spectrum() -> usize {
    addr_of_mut!(SPECTRUM) as usize
}
#[no_mangle]
pub extern "C" fn open_result() -> usize {
    addr_of_mut!(RESULT) as usize
}
#[no_mangle]
pub extern "C" fn open_positions() -> usize {
    unsafe { addr_of_mut!(GRID.pos) as usize }
}
#[no_mangle]
pub extern "C" fn open_slopes() -> usize {
    unsafe { addr_of_mut!(GRID.slope) as usize }
}

#[inline(always)]
fn phase(c: &[f64; 8], x: f64, z: f64, t: f64) -> f64 {
    let [_, kx, kz, _, _, _, w, offset] = *c;
    kx * x + kz * z - w * t + offset
}
// Stationary shoaling envelopes, local coordinates from East Beach.
// Carry the gradients and second derivative along the moving board so
// heave cannot acquire a spurious impulse at a change in wave exposure.
// Fitted to the *locations* of shoals, not an inversion of tidal data.
#[derive(Clone, Copy)]
struct Gain {
    a: f64,
    x: f64,
    z: f64,
    d2: f64,
}
const ONE: Gain = Gain {
    a: 1.,
    x: 0.,
    z: 0.,
    d2: 0.,
};
impl Gain {
    #[inline(always)]
    fn add(&mut self, weight: f64, p: Gain) {
        self.a += weight * p.a;
        self.x += weight * p.x;
        self.z += weight * p.z;
        self.d2 += weight * p.d2;
    }
}
#[inline(always)]
fn envelopes(x: f64, z: f64, vx: f64, vz: f64) -> (Gain, Gain) {
    if !unsafe { GATE } {
        return (ONE, ONE);
    }
    let patch = |cx: f64, cz: f64, rx: f64, rz: f64| {
        let u = (x - cx) / rx;
        let v = (z - cz) / rz;
        let e = crate::exp(-u * u - v * v);
        let du = vx / rx;
        let dv = vz / rz;
        let r = u * du + v * dv;
        Gain {
            a: e,
            x: -2. * u * e / rx,
            z: -2. * v * e / rz,
            d2: e * (4. * r * r - 2. * (du * du + dv * dv)),
        }
    };
    let mut wind = ONE;
    let mut swell = patch(-3150., -1180., 1970., 1690.);
    // An exposed mid-channel, the shoal inside North Tower and the
    // Fort Point wedge on the southern shore. Shelter behind the island.
    wind.add(0.18, patch(-2340., -1180., 780., 1020.));
    wind.add(0.38, patch(-2230., -1840., 490., 255.));
    wind.add(0.52, patch(-2360., -395., 410., 185.));
    wind.add(-0.52, patch(2940., -1970., 370., 166.));
    swell.add(0.5, patch(-2360., -395., 550., 185.));
    (wind, swell)
}
#[inline(always)]
fn trains(terms: &Spectrum) -> &[[f64; 8]] {
    &terms[..if unsafe { GATE } { 6 } else { 5 }]
}
#[inline(always)]
fn elevation(terms: &Spectrum, x: f64, z: f64, t: f64) -> (f64, f64) {
    let (mut y, mut acc) = (0., 0.);
    let (wind, swell) = envelopes(x, z, 0., 0.);
    for (i, c) in trains(terms).iter().enumerate() {
        let (level, _, curvature) = component(c, c[0] * cos(phase(c, x, z, t)));
        let a = if i == 5 { swell.a } else { wind.a };
        y += a * level;
        acc += a * curvature * (c[5] * c[5] / 9.81);
    }
    (y, acc)
}
#[no_mangle]
pub extern "C" fn open_height(x: f64, z: f64, t: f64) -> f64 {
    elevation(unsafe { &*addr_of!(SPECTRUM) }, x, z, t).0
}
#[no_mangle]
pub extern "C" fn open_sample(x: f64, z: f64, t: f64, vx: f64, vz: f64, current: f64) {
    let q = sample(x, z, t, vx, vz, current, 0.);
    unsafe { RESULT[..8].copy_from_slice(&q) }
}
#[inline(always)]
fn sample(x: f64, z: f64, t: f64, vx: f64, vz: f64, current: f64, depth: f64) -> [f64; 8] {
    let terms = unsafe { &*addr_of!(SPECTRUM) };
    let (wind, swell) = envelopes(x, z, vx, vz);
    let mut acc = 0.;
    let (mut y, mut dx, mut dz, mut dt, mut u, mut v, mut bias, mut orbital) =
        (0., 0., 0., 0., current, 0., 0., 0.);
    for (i, c) in trains(terms).iter().enumerate() {
        let [a, kx, kz, nx, nz, omega, w, _] = *c;
        let g = if i == 5 { swell } else { wind };
        let p = phase(c, x, z, t);
        let h = a * cos(p);
        let (level, factor, curvature) = component(c, h);
        let b = a * sin(p);
        let s = b * factor;
        let k = omega * omega / 9.81;
        let scale = omega
            * g.a
            * if depth > 0. {
                crate::exp(-k * depth)
            } else {
                1.
            };
        y += g.a * level;
        acc += g.a * curvature * k;
        dx += g.x * level - g.a * s * kx;
        dz += g.z * level - g.a * s * kz;
        dt += g.a * s * w;
        u += h * scale * nx;
        v += h * scale * nz;
        orbital += b * scale;
        let relative = kx * vx + kz * vz - w;
        bias += g.d2 * level
            - 2. * (g.x * vx + g.z * vz) * s * relative
            - g.a * curvature * relative * relative;
    }
    let white = spill(acc)
        * if depth > 0. {
            crate::exp(-depth / 0.25)
        } else {
            1.
        };
    let drift = 0.14 * white * 9.81 / terms[0][5];
    u += drift * terms[0][3];
    v += drift * terms[0][4];
    [
        y,
        dx,
        dz,
        if depth > 0. { orbital } else { dt },
        u,
        v,
        bias,
        white,
    ]
}
#[no_mangle]
pub extern "C" fn open_flow(x: f64, z: f64, t: f64, depth: f64, current: f64) {
    let q = sample(x, z, t, 0., 0., current, depth.max(1e-10));
    unsafe { RESULT[8..].copy_from_slice(&[q[4], q[3], q[5], q[7]]) }
}

// The horizontal chart and the far-field taper do not depend on weather.
// Their f32 sample locations are also the positions submitted to WebGL.
#[no_mangle]
pub extern "C" fn open_init() -> usize {
    let g = unsafe { &mut *addr_of_mut!(GRID) };
    for i in 0..N {
        let r = i as f64 - HALF as f64;
        let a = r / HALF as f64;
        g.coord[i] = (r * 0.236 + 57. * pow(a, 5.) + 512. * pow(a, 15.)) as f32;
    }
    for j in 0..N {
        for i in 0..N {
            let k = j * N + i;
            let x = g.coord[i];
            let z = g.coord[j];
            g.pos[k] = [x, 0., z];
            let q = hypot(x as f64, z as f64) / 66.;
            g.fade[k] = (q * q) as f32;
        }
    }
    N
}

#[no_mangle]
pub extern "C" fn open_mesh(x: f64, z: f64, t: f64) {
    let terms = unsafe { &*addr_of!(SPECTRUM) };
    let g = unsafe { &mut *addr_of_mut!(GRID) };
    for j in 0..N {
        let world_z = z + g.coord[j] as f64;
        for i in 0..N {
            let k = j * N + i;
            let world_x = x + g.coord[i] as f64;
            let (height, acc) = elevation(terms, world_x, world_z, t);
            // Resolve full ridges for the first few wavelengths in the strait.
            let r2 = g.fade[k] as f64;
            let fade = 1. / (1. + if unsafe { GATE } { 0.163 * r2 * r2 } else { r2 });
            g.pos[k][1] = (fade * height) as f32;
            g.slope[k][2] = (spill(acc) * fade) as f32;
        }
    }
    // Finite differences of the f32 displacement keep shading on the
    // rendered shape. Leave the horizon boundary flat.
    for j in 1..N - 1 {
        let dz = g.coord[j + 1] as f64 - g.coord[j - 1] as f64;
        for i in 1..N - 1 {
            let k = j * N + i;
            let dx = g.coord[i + 1] as f64 - g.coord[i - 1] as f64;
            let a = g.pos[k - 1][1] as f64;
            let b = g.pos[k + 1][1] as f64;
            let c = g.pos[k - N][1] as f64;
            let d = g.pos[k + N][1] as f64;
            g.slope[k] = [((a - b) / dx) as f32, ((c - d) / dz) as f32, g.slope[k][2]];
        }
    }
}

// Surface spray is a tracer, not a second impulse on the board. Reconstruct
// one active emission per patch from world space so frame rate and camera
// movement cannot reset windrows. Follow the *water* at detachment and
// entrain some air. The faster crest can then overtake and swallow spray.
const RADIUS: i32 = 29;
const CAPACITY: usize = ((2 * RADIUS + 1) * (2 * RADIUS + 1) * 4) as usize;
static mut CAPS: [[f32; 5]; CAPACITY] = [[0.; 5]; CAPACITY];
#[no_mangle]
pub extern "C" fn open_caps() -> usize {
    addr_of_mut!(CAPS) as usize
}
#[no_mangle]
pub extern "C" fn open_capacity() -> usize {
    CAPACITY
}

#[no_mangle]
pub extern "C" fn open_spindrift(x: f64, z: f64, t: f64, current: f64, wind: f64) -> usize {
    let terms = unsafe { &*addr_of!(SPECTRUM) };
    if !unsafe { GATE } || terms[0][0] == 0. {
        return 0;
    }
    let drops = unsafe { &mut *addr_of_mut!(CAPS) };
    let mut count = 0;
    let ix = crate::floor(x) as i32;
    let iz = crate::floor(z) as i32;
    for j in iz - RADIUS..=iz + RADIUS {
        for i in ix - RADIUS..=ix + RADIUS {
            let mut seed =
                (i as u32).wrapping_mul(0x9e3779b1) ^ (j as u32).wrapping_mul(0x7f4a7c15);
            seed ^= seed >> 15;
            let mut rnd = || {
                seed = seed.wrapping_mul(1664525).wrapping_add(1013904223);
                seed as f64 / 4294967296.
            };
            let a = i as f64 + rnd();
            let b = j as f64 + rnd();
            let dist2 = (a - x) * (a - x) + (b - z) * (b - z);
            if dist2 > 756. {
                continue;
            }
            let clock = t / 0.75 + rnd();
            let age = 0.75 * (clock - crate::floor(clock));
            let (y, acc) = elevation(terms, a, b, t - age);
            let white = spill(acc);
            if white < 0.04 {
                continue;
            }
            let q = sample(a, b, t - age, 0., 0., current, 0.);
            let fade = ((756. - dist2) / 230.).min(1.) * (age * 15.).min(1.) * (1. - age / 0.75);
            for _ in 0..4 {
                let size = rnd();
                let lift = (1.45 + 1.72 * white) * (0.68 + 0.55 * rnd());
                let drag = 1.8 - size;
                let flight = (1. - crate::exp(-age * drag)) / drag;
                let dx =
                    (q[4] + 1.65 * (rnd() - 0.5)) * flight + terms[0][3] * wind * (age - flight);
                let dz =
                    (q[5] + 1.65 * (rnd() - 0.5)) * flight + terms[0][4] * wind * (age - flight);
                let h = y + 0.06 + (lift + q[3]) * flight - 9.81 * (age - flight) / drag;
                let altitude = h - elevation(terms, a + dx, b + dz, t).0;
                if altitude <= 0. {
                    continue;
                }
                let alpha = white * fade * (altitude * 9.).min(1.);
                drops[count] = [
                    (a - x + dx) as f32,
                    h as f32,
                    (b - z + dz) as f32,
                    (0.07 + size * size * 0.46 + age * 0.26) as f32,
                    alpha as f32,
                ];
                count += 1;
            }
        }
    }
    count
}
