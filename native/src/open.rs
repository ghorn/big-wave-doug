// Directional wave trains. conditions.js computes the spectrum when the
// weather changes. Hull probes, the foil and the visible grid all sample it
// in world coordinates with the same phase order and moving current.
use crate::{cos, hypot, pow, sin};
use core::ptr::{addr_of, addr_of_mut};

// Crissy uses six free trains followed by three bound sum interactions.
// Other locations use only their original five directional free trains.
const FREE: usize = 6;
const TERMS: usize = FREE + 3;
const HALF: usize = 57;
const N: usize = 2 * HALF + 1;
const LEN: usize = N * N;
type Spectrum = [[f64; 8]; TERMS];
static mut SPECTRUM: Spectrum = [[0.; 8]; TERMS];
static mut RESULT: [f64; 12] = [0.; 12];
static mut GATE: bool = false;
static mut CURRENT: f64 = 0.;
static mut ONSET: f64 = 0.23;
#[no_mangle]
pub extern "C" fn open_weather(onset: f64, gate: bool, start: f64, step: f64, current: f64) {
    unsafe {
        ONSET = onset;
        GATE = gate;
        START = start;
        STEP = step;
        CURRENT = current;
    }
}
// Dimensionless downward crest acceleration, relative to gravity.
// A tuned proxy for local whitecapping, not a plunging breaker.
#[inline(always)]
fn spill(acc: f64) -> f64 {
    let u = ((acc - unsafe { ONSET }) / 0.16).clamp(0., 1.);
    u * u * (3. - 2. * u)
}
// The four B-spline controls surrounding a sample are shared across all
// spectral components and the depth profile. C² fields keep the acceleration
// seen by heave continuous as a moving rider crosses a station boundary.
const STATIONS: usize = 257;
type Row = [f64; 4]; // normal phase integral, amplitudes A and B, depth
type Ray = [Row; STATIONS];
static mut RAYS: [Ray; TERMS] = [[[0.; 4]; STATIONS]; TERMS];
static mut START: f64 = 0.;
static mut STEP: f64 = 1.;
#[no_mangle]
pub extern "C" fn open_rays() -> usize {
    addr_of_mut!(RAYS) as usize
}
#[derive(Clone, Copy)]
struct Weights {
    j: usize,
    w: Row,
    d: Row,
    dd: Row,
    beyond: f64,
}
#[inline(always)]
fn weights(x: f64, z: f64) -> Weights {
    let (u, step) = unsafe { (if GATE { x } else { z } - START, STEP) };
    let j = (u / step).clamp(1., (STATIONS - 2) as f64);
    let n = (j as usize).min(STATIONS - 3);
    let s = j - n as f64;
    let q = 1. - s;
    let d = 1. / step;
    let dd = d * d;
    Weights {
        j: n - 1,
        w: [
            q * q * q / 6.,
            (4. - 6. * s * s + 3. * s * s * s) / 6.,
            (4. - 6. * q * q + 3. * q * q * q) / 6.,
            s * s * s / 6.,
        ],
        d: [
            -0.5 * q * q * d,
            (1.5 * s * s - 2. * s) * d,
            (2. * q - 1.5 * q * q) * d,
            0.5 * s * s * d,
        ],
        dd: [q * dd, (3. * s - 2.) * dd, (3. * q - 2.) * dd, s * dd],
        beyond: u - j * step,
    }
}
impl Weights {
    #[inline(always)]
    fn dot(&self, ray: &Ray, w: Row, col: usize) -> f64 {
        let i = self.j;
        w[0] * ray[i][col]
            + w[1] * ray[i + 1][col]
            + w[2] * ray[i + 2][col]
            + w[3] * ray[i + 3][col]
    }
    #[inline(always)]
    fn level(&self, ray: &Ray, col: usize) -> f64 {
        self.dot(ray, self.w, col)
    }
    #[inline(always)]
    fn phase(&self, ray: &Ray, c: &[f64; 8], tangent: f64, t: f64) -> f64 {
        let tail = if self.beyond.abs() > 1e-9 {
            self.beyond * self.dot(ray, self.d, 0)
        } else {
            0.
        };
        self.level(ray, 0) + tail + tangent * if unsafe { GATE } { c[2] } else { c[1] } - c[6] * t
            + c[7]
    }
}
#[inline(always)]
fn ray(i: usize) -> &'static Ray {
    unsafe { &(*addr_of!(RAYS))[i] }
}

// A one-dimensional eikonal approximation sets the phase along the
// channel. Honour transverse changes in water column for orbital decay and
// no-penetration without inventing an independently drifting second phase.
static mut BED: [[f64; 5]; 4] = [[0.; 5]; 4];
#[no_mangle]
pub extern "C" fn open_bed() -> usize {
    addr_of_mut!(BED) as usize
}
fn column(x: f64, z: f64, f: Weights) -> (f64, f64, f64) {
    if !unsafe { GATE } {
        return (f.level(ray(0), 3), 0., f.dot(ray(0), f.d, 3));
    }
    let (mut h, mut hx, mut hz) = (13., 0., 0.);
    for &[cx, cz, rx, rz, dh] in unsafe { &*addr_of!(BED) } {
        let sx = (x - cx) / rx;
        let sz = (z - cz) / rz;
        let delta = dh * crate::exp(-sx * sx - sz * sz);
        h += delta;
        hx -= 2. * sx * delta / rx;
        hz -= 2. * sz * delta / rz;
    }
    (h, hx, hz)
}

#[no_mangle]
pub extern "C" fn open_primary(x: f64, z: f64) {
    let f = weights(x, z);
    let r = ray(0);
    let c = unsafe { &(*addr_of!(SPECTRUM))[0] };
    let gate = unsafe { GATE };
    let kn = f.dot(r, f.d, 0);
    let p = f.phase(r, c, if gate { z } else { x }, 0.);
    let (wind, _) = envelopes(x, z, 0., 0.);
    unsafe {
        RESULT[..6].copy_from_slice(&[
            f.level(r, 1) * wind.a,
            if gate { kn } else { c[1] },
            if gate { c[2] } else { kn },
            p,
            f.level(r, 3),
            column(x, z, f).0,
        ]);
    }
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
    &terms[..if unsafe { GATE } { TERMS } else { 5 }]
}
#[inline(always)]
fn elevation(terms: &Spectrum, x: f64, z: f64, t: f64) -> (f64, f64) {
    let (mut y, mut acc) = (0., 0.);
    let (wind, swell) = envelopes(x, z, 0., 0.);
    let f = weights(x, z);
    let tangent = if unsafe { GATE } { z } else { x };
    for (i, c) in trains(terms).iter().enumerate() {
        let r = ray(i);
        let a = if i == 5 { swell.a } else { wind.a };
        let co = cos(f.phase(r, c, tangent, t));
        let u = f.level(r, 1) * co;
        let v = f.level(r, 2) * (2. * co * co - 1.);
        y += a * (u + v);
        let sigma = if unsafe { GATE } {
            c[6] - unsafe { CURRENT } * f.dot(r, f.d, 0)
        } else {
            c[5]
        };
        acc += a * (u + 4. * v) * (sigma * sigma / 9.81);
    }
    (y, acc)
}
#[no_mangle]
pub extern "C" fn open_height(x: f64, z: f64, t: f64) -> f64 {
    elevation(unsafe { &*addr_of!(SPECTRUM) }, x, z, t).0
}
#[no_mangle]
pub extern "C" fn open_sample(x: f64, z: f64, t: f64, vx: f64, vz: f64, current: f64) {
    let q = sample(x, z, t, vx, vz, current, 0., false);
    unsafe { RESULT[..8].copy_from_slice(&q) }
}
#[inline(always)]
fn sample(
    x: f64,
    z: f64,
    t: f64,
    vx: f64,
    vz: f64,
    current: f64,
    depth: f64,
    submerged: bool,
) -> [f64; 8] {
    let terms = unsafe { &*addr_of!(SPECTRUM) };
    let (wind, swell) = envelopes(x, z, vx, vz);
    let mut acc = 0.;
    let (mut y, mut dx, mut dz, mut dt, mut u, mut v, mut bias, mut orbital) =
        (0., 0., 0., 0., current, 0., 0., 0.);
    let f = weights(x, z);
    let gate = unsafe { GATE };
    let (tangent, speed) = if gate { (z, vx) } else { (x, vz) };
    let h = f.level(ray(0), 3);
    // Stretch surface-relative depths over the instantaneous wet column.
    let eta = if submerged {
        elevation(terms, x, z, t).0
    } else {
        0.
    };
    let (height, hx, hz) = if submerged {
        column(x, z, f)
    } else {
        (h, 0., 0.)
    };
    let wet = (1. - depth / (height + eta).max(0.01)).clamp(0., 1.);
    // Map transverse relief onto the propagation transect. Match physical
    // depth near the surface and the full reference depth at the bed.
    // An approximation away from the axis, without lateral refraction.
    let local = (1. - wet) * height;
    let d = h * local / (local + h * wet);
    let mut surface_u = current;
    let mut surface_v = 0.;
    let mut surface_w = 0.;
    let (mut windrow_x, mut windrow_z, mut primary_k) = (0., 0., 0.);
    for (i, c) in trains(terms).iter().enumerate() {
        let r = ray(i);
        let g = if i == 5 { swell } else { wind };
        let p = f.phase(r, c, tangent, t);
        let (co, si) = (cos(p), sin(p));
        let (co2, si2) = (2. * co * co - 1., 2. * si * co);
        let kn = f.dot(r, f.d, 0);
        let (kx, kz) = if gate { (kn, c[2]) } else { (c[1], kn) };
        let w = c[6];
        let a = f.level(r, 1);
        let b = f.level(r, 2);
        let (da, db) = (f.dot(r, f.d, 1), f.dot(r, f.d, 2));
        let normal = da * co + db * co2;
        let level = a * co + b * co2;
        let slope = a * si + 2. * b * si2;
        let curvature = a * co + 4. * b * co2;
        y += g.a * level;
        let sigma = w - current * kx;
        acc += g.a * curvature * (sigma * sigma / 9.81);
        dx += g.x * level + g.a * ((if gate { normal } else { 0. }) - slope * kx);
        dz += g.z * level + g.a * ((if gate { 0. } else { normal }) - slope * kz);
        dt += g.a * slope * w;
        let relative = kx * vx + kz * vz - w;
        let along = normal * speed - slope * relative;
        let curvature_along = (f.dot(r, f.dd, 1) * co + f.dot(r, f.dd, 2) * co2
            - slope * f.dot(r, f.dd, 0))
            * speed
            * speed
            - 2. * (da * si + 2. * db * si2) * speed * relative
            - curvature * relative * relative;
        bias += g.d2 * level + 2. * (g.x * vx + g.z * vz) * along + g.a * curvature_along;

        // In the parallel deep-water limit the bound sum potential vanishes.
        // Their contribution to the surface kinematics is enforced below.
        if i >= FREE {
            continue;
        }
        // Airy horizontal and vertical orbit factors, evaluated as decaying
        // exponentials for both deep and shallow limits. The second-order
        // surface harmonic does not by itself describe the flow at depth.
        let k = crate::sqrt(kx * kx + kz * kz);

        let (nx, nz) = (kx / k, kz / k);
        if i == 0 {
            // The whitecap slip remains a tuned fraction of the local
            // phase velocity. It follows the refracted primary direction.
            primary_k = k;
            windrow_x = 0.14 * sigma * nx / k;
            windrow_z = 0.14 * sigma * nz / k;
        }
        let e = crate::exp(-2. * k * h);
        let fwd = if submerged { crate::exp(-k * d) } else { 1. };
        let rev = e / fwd;
        let inv = 1. / (1. - e);
        let scale = g.a * sigma;
        let first = a * scale;
        // Stokes II potential, reduced by the same proportion as the
        // bound harmonic when approaching the truncation limit.
        let tkh = (1. - e) / (1. + e);
        let second =
            scale * b * 3. * e * (1. + tkh) * (1. + tkh) * (1. + tkh) * inv / (3. - tkh * tkh);
        let fluid = first * co * (fwd + rev) * inv + second * co2 * (fwd * fwd + rev * rev);
        u += fluid * nx;
        v += fluid * nz;
        if submerged {
            let surf = first * co * (1. + e) * inv + second * co2 * (1. + e * e);
            surface_u += surf * nx;
            surface_v += surf * nz;
            surface_w += first * si + second * si2 * (1. - e * e);
            orbital += first * si * (fwd - rev) * inv + second * si2 * (fwd * fwd - rev * rev);
        }
    }
    let cap = spill(acc);
    let white = cap
        * if submerged {
            crate::exp(-depth / 0.25) * wet
        } else {
            1.
        };
    u += windrow_x * white;
    v += windrow_z * white;
    if submerged {
        // Reconcile the superposed field with the actual moving surface
        // and the gently sloping propagation bed, including mean current.
        surface_u += windrow_x * cap;
        surface_v += windrow_z * cap;
        let residual = dt + surface_u * dx + surface_v * dz - surface_w;
        let bed = -hx * u - hz * v;
        orbital += residual * wet * crate::exp(-d * primary_k) + (1. - wet) * bed;
    }
    [
        y,
        dx,
        dz,
        if submerged { orbital } else { dt },
        u,
        v,
        bias,
        white,
    ]
}
#[no_mangle]
pub extern "C" fn open_flow(x: f64, z: f64, t: f64, depth: f64, current: f64) {
    let q = sample(x, z, t, 0., 0., current, depth.max(0.), true);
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
            let q = sample(a, b, t - age, 0., 0., current, 0., false);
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
                let h = y + 0.06 + (lift + q[3] + q[1] * q[4] + q[2] * q[5]) * flight
                    - 9.81 * (age - flight) / drag;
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
