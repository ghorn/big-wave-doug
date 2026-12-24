//! Vortex pairs on the unrolled wave. Screens and riders use the same
//! ordered f32 endpoints. Accumulate advection and pressure at f64.
use crate::math::smooth;
use crate::{cos, exp, sin};
pub(crate) const MAX_EDDIES: usize = 2048;
const DT: f64 = 1. / 20.;
#[derive(Default, Copy, Clone)]
struct Core {
    x: f64,
    y: f64,
    r: f64,
    circulation: f64,
    age: f64,
    g: f64,
    u: f64,
    v: f64,
}
const EMPTY: Core = Core {
    x: 0.,
    y: 0.,
    r: 0.,
    circulation: 0.,
    age: 0.,
    g: 0.,
    u: 0.,
    v: 0.,
};
struct Flow {
    seed: u32,
    n: usize,
    points: [Core; MAX_EDDIES],
    output: [[f32; 8]; MAX_EDDIES],
    snap: [[f32; 8]; MAX_EDDIES],
    active: [[f64; 4]; MAX_EDDIES],
    drift: [f64; 2],
}
static mut FLOW: Flow = Flow {
    seed: 0,
    n: 0,
    points: [EMPTY; MAX_EDDIES],
    output: [[0.; 8]; MAX_EDDIES],
    snap: [[0.; 8]; MAX_EDDIES],
    active: [[0.; 4]; MAX_EDDIES],
    drift: [0.; 2],
};
fn flow() -> &'static mut Flow {
    unsafe { &mut *core::ptr::addr_of_mut!(FLOW) }
}
#[no_mangle]
pub extern "C" fn current(y: f64) -> f64 {
    4.4 - 2.85 * smooth(y / 8.26) + 1.65 * smooth((y - 16.52) / 3.15) + 6. * smooth((y - 22.) / 10.)
}
#[inline]
pub fn spin(g: f64, r: f64, d: f64) -> f64 {
    let w = (1. - d / (9. * r)).max(0.);
    g * w * w / (r + d)
}
impl Flow {
    fn random(&mut self) -> f64 {
        self.seed = self.seed.wrapping_mul(1664525).wrapping_add(1013904223);
        self.seed as f64 / 4294967296.
    }
    fn pair(&mut self, x: f64, dx: f64, y: f64, dy: f64, r: f64, dr: f64, a: f64, da: f64) {
        let x = x + dx * self.random();
        let y = y + dy * self.random();
        let r = r + dr * self.random();
        let strength = a + da * self.random();
        let theta = 6.283185 * self.random();
        for sign in [-1., 1.] {
            let k = sign * 1.15 * r;
            self.points[self.n] = Core {
                x: x + k * cos(theta),
                y: y + k * sin(theta),
                r: r * r,
                circulation: sign * strength * r * 2.4,
                ..EMPTY
            };
            self.n += 1;
        }
    }
    fn tick(&mut self, k: i32) {
        if k % 3 == 0 {
            self.pair(25., 4., -8., 23., 0.62, 0.85, 0.05, 0.05)
        }
        if k % 4 == 0 {
            self.pair(10., 4., 3., 13., 0.52, 0.66, 0.32, 0.52)
        }
        if k % 2 == 0 {
            self.pair(3., 9., 19., 8., 0.43, 0.86, 1.18, 1.05)
        }
        if k % 3 == 0 {
            self.pair(1.5, 3., -7., 16., 0.48, 1.08, 0.75, 1.08)
        }
        let mut n = 0;
        for i in 0..self.n {
            let mut p = self.points[i];
            if p.x <= -39. || p.y >= 42. {
                continue;
            }
            p.g = p.circulation * smooth(p.age / 0.32) * exp(-0.39 * p.age);
            p.u = -11.6;
            p.v = current(p.y);
            for q in &mut self.points[..n] {
                let dx = p.x - q.x;
                let dy = p.y - q.y;
                let d = dx * dx + dy * dy;
                if d >= 9. * p.r.max(q.r) {
                    continue;
                }
                let up = spin(p.g, p.r, d);
                let uq = spin(q.g, q.r, d);
                q.u += dy * up;
                q.v -= dx * up;
                p.u -= dy * uq;
                p.v += dx * uq;
            }
            self.points[n] = p;
            n += 1;
        }
        self.n = n;
        for (p, a) in self.points[..n].iter_mut().zip(self.output.iter_mut()) {
            a[..4].copy_from_slice(&[p.x as f32, p.y as f32, p.r as f32, p.g as f32]);
            p.x += DT * p.u;
            p.y += DT * p.v;
            p.r += 4. * 0.036 * DT;
            p.age += DT;
            let g = p.circulation * smooth(p.age / 0.32) * exp(-0.39 * p.age);
            a[4..].copy_from_slice(&[p.x as f32, p.y as f32, p.r as f32, g as f32]);
        }
    }
}
#[no_mangle]
pub extern "C" fn eddy_step(k: i32) -> usize {
    let m = flow();
    if k == 0 {
        m.seed = 2067;
        m.n = 0;
        for t in -100..0 {
            m.tick(t)
        }
    }
    m.tick(k);
    m.n
}
#[no_mangle]
pub extern "C" fn eddy_ptr(slot: i32) -> *const u8 {
    let m = flow();
    match slot {
        0 => m.output.as_ptr().cast(),
        1 => m.snap.as_ptr().cast(),
        _ => m.drift.as_ptr().cast(),
    }
}
// Snapshot layout is [x, z, radius squared, circulation] at two
// consecutive water ticks. Keep the cheap x rejection before other probes.
#[inline]
fn interpolate(e: &[f32; 8], f: f64, i: usize) -> f64 {
    (1. - f) * e[i] as f64 + f * e[i + 4] as f64
}

#[no_mangle]
pub extern "C" fn eddy_near(n: usize, f: f64, center: f64, half: f64) -> usize {
    let m = flow();
    let mut count = 0;
    for e in &m.snap[..n] {
        let x = interpolate(e, f, 0);
        let dist = (x - center).abs() - half;
        if dist > 0. && dist * dist > 9. * e[6] as f64 {
            continue;
        }
        m.active[count] = [x, interpolate(e, f, 1), interpolate(e, f, 2), interpolate(e, f, 3)];
        count += 1;
    }
    count
}
#[no_mangle]
pub extern "C" fn eddy_head(n: usize, d: f64, y: f64, developed: f64) -> f64 {
    let mut pressure = 0.;
    for &[x, z, r, g] in &flow().active[..n] {
        let dx = d - x;
        let dy = y - z;
        let q = dx * dx + dy * dy;
        if q >= 9. * r {
            continue;
        }
        let w = spin(g * developed, r, q);
        pressure += w * w * (1.65 * q - r);
    }
    pressure /= 2. * 9.81;
    pressure / (1. + pressure.abs() * 4.5)
}
#[no_mangle]
pub extern "C" fn eddy_drift(n: usize, f: f64, d: f64, y: f64, length: f64, developed: f64) {
    let m = flow();
    let mut u = 0.;
    let mut v = 0.;
    let foot = length * 0.36;
    for e in &m.snap[..n] {
        let x = d - interpolate(e, f, 0);
        if x * x > 9. * e[6] as f64 {
            continue;
        }
        let z = y - interpolate(e, f, 1);
        let q = x * x + z * z;
        let r = interpolate(e, f, 2);
        if q >= 9. * r {
            continue;
        }
        let w = spin(interpolate(e, f, 3), r, q) * r / (r + foot * foot);
        u -= w * z;
        v += w * x;
    }
    let weight = 0.42 * developed * smooth((d + 36.) / 7.);
    m.drift = [u * weight, v * weight];
}
