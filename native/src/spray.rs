// Spray is passive. Inputs are snapshots of the same water, wake, and
// impact grids used by the rider. Reuse the staging buffers per draw.
use crate::sea::{water_at, Column, REEF_RUN};
use crate::{cos, exp, floor, hypot, pow, sin, sqrt};
use core::f64::consts::PI;
const CAP: usize = 22200;
static mut POS: [[f32; 3]; CAP] = [[0.; 3]; CAP];
static mut FX: [[f32; 4]; CAP] = [[0.; 4]; CAP];
static mut PLANE: [[f32; 3]; ROLL] = [[0.; 3]; ROLL];
static mut SEED: [[f64; 7]; 4400] = [[0.; 7]; 4400];
use crate::wake::TRACK as INPUT;
#[no_mangle]
pub extern "C" fn spray_xyz() -> *mut f32 {
    core::ptr::addr_of_mut!(POS).cast()
}
#[no_mangle]
pub extern "C" fn spray_fx() -> *mut f32 {
    core::ptr::addr_of_mut!(FX).cast()
}
#[no_mangle]
pub extern "C" fn spray_plane() -> *mut f32 {
    core::ptr::addr_of_mut!(PLANE).cast()
}
#[no_mangle]
pub extern "C" fn spray_seed() -> *mut f64 {
    core::ptr::addr_of_mut!(SEED).cast()
}
fn pos(i: usize, x: f64, y: f64, z: f64) {
    unsafe { POS[i] = [x as f32, y as f32, z as f32] }
}
fn fx(i: usize, x: f64, y: f64, z: f64, w: f64) {
    unsafe { FX[i] = [x as f32, y as f32, z as f32, w as f32] }
}
fn plane(i: usize, x: f64, y: f64, z: f64) {
    unsafe { PLANE[i] = [x as f32, y as f32, z as f32] }
}
fn sat(x: f64) -> f64 {
    x.clamp(0., 1.)
}
fn smooth(x: f64) -> f64 {
    let x = sat(x);
    x * x * (3. - 2. * x)
}
fn fract(x: f64) -> f64 {
    x - floor(x)
}
fn sq(x: f64) -> f64 {
    x * x
}
fn mix(a: f64, b: f64, f: f64) -> f64 {
    a + f * (b - a)
}

use crate::shape::render_frame;
pub use crate::shape::section;
fn flat(a: f64, r: &Column) -> (f64, f64, f64) {
    let base = r.shape * r.rz + (1. - r.shape) * r.width + r.arc;
    let run = -8. * a + (8. - base) * a / (1. + 4. * a * a);
    let len = 8. + (base - 8.) * (1. - 4. * a * a) / sq(1. + 4. * a * a);
    let q = (run / REEF_RUN).min(1.);
    let slope = 30. * r.datum / REEF_RUN * q * q * sq(1. - q);
    (run, len, slope)
}
fn flat_angle(m: f64, r: &Column) -> f64 {
    let mut a = -m / 8.;
    for _ in 0..5 {
        let (run, len, s) = flat(a, r);
        a = (a + (run - m) / (len * hypot(1., s))).min(0.)
    }
    a
}
fn tangent(a: f64, r: &Column) -> f64 {
    r.rz * cos(a) * r.shape + (1. - r.shape) * r.width + r.arc * cos(2. * a) + r.bowl * sin(2. * a)
        - 0.59 * r.shelf * (sin(2. * a) * sin(3. * a) + 3. * sq(sin(a)) * cos(3. * a))
}
fn components(a: f64, r: &Column) -> (f64, f64) {
    let (y, z) = if a <= 0. {
        (1., -flat(a, r).2)
    } else if a > PI && r.spill {
        let d = a - PI;
        let z = (1. - r.shape) * r.width + r.arc - r.rz * r.shape;
        let m = sq(z / (r.width + r.arc));
        let w = 1. / (1. + 0.5 * d * d);
        let y = 2. * r.h * exp(-0.25 * d * d * (m + (1. - m) * w));
        (z, -0.5 * d * y * (m + (1. - m) * w * w))
    } else if a > PI {
        (
            -r.jet_slope(),
            -1.16 * r.h * (a - PI),
        )
    } else {
        (tangent(a, r), r.h * sin(a))
    };
    (y, z)
}
pub fn metric(a: f64, r: &Column) -> f64 {
    if a <= 0. {
        let (_, len, slope) = flat(a, r);
        return len * hypot(1., slope);
    }
    let (y, z) = components(a, r);
    if a > PI && r.spill {
        hypot(y, z)
    } else {
        hypot(z, y).max(0.1)
    }
}
fn normal(a: f64, r: &Column) -> (f64, f64) {
    let (y, z) = components(a, r);
    let radius = hypot(z, y).max(0.1);
    (y / radius, z / radius)
}
pub fn spill_edge(r: &Column, t: f64, age: f64) -> (f64, f64) {
    let u = r.u;
    let tongues = 0.085 * sin(0.79 * u + 1.17 * t)
        + 0.048 * sin(1.77 * u - 0.94 * t)
        + 0.019 * sin(3.25 * u + 3.1 * t);
    let front = if age < 7.2 {
        PI * (1. - smooth(age / 7.2))
    } else {
        flat_angle(3.8 * sq(age - 7.2) / (age - 7.2 + 1.8), r)
    };
    (front - tongues * smooth(age / 2.), front)
}
#[no_mangle]
pub unsafe extern "C" fn spray_spill() {
    let s = render_frame();
    let t = s.t;
    for i in 0..193 {
        let q = i as f64 / 192. * 2. - 1.;
        let x = q * (38. + 74. * pow(q, 4.));
        let (r, age) = s.section(x, false);
        let u = r.u;
        let (front, core) = spill_edge(&r, t, age);
        let amount = smooth(r.breaking * 2.) * smooth((1. - q.abs()) * 6.);
        let depth = amount
            * (1.18
                + 1.66 * r.breaking
                + 0.38 * sin(u * 0.47 + t * 1.45)
                + 0.32 * sin(u * 1.65 - 3.1 * t));
        for j in 0..41 {
            let v = j as f64 / 40.;
            let a = core
                + (PI - core) * (v - 0.072 * sin(PI * 3.3 * v) * pow(1. - v, 3.))
                + (front - core) * (1. - smooth(3. * v));
            let rise = (a - PI) * r.h;
            let (ny, nz) = normal(a, &r);
            let (y, z) = r.profile(a, t, s.dev);
            let h = rise + 6. * t;
            let lobe = sin(0.49 * u + 0.51 * h)
                + 0.68 * sin(0.92 * h - 0.36 * u)
                + 0.51 * sin(1.43 * u + 0.31 * h)
                + 0.65 * cos(0.63 * u - 0.77 * h);
            let billow =
                (0.36 + 0.78 * (1. - v) + 0.13 * lobe) * smooth(v * 10.) * smooth((1. - v) * 4.);
            let dist = depth * billow - 0.15;
            let k = j * 193 + i;
            pos(k, x, y + ny * dist, z + nz * dist);
            fx(
                k,
                v,
                rise,
                billow,
                amount * smooth(v * 7.) * smooth((1. - v) * 7.5),
            )
        }
    }
}
// Launch history. Integer step t lives in slot t % 48. Missing neighbors
// retain a valid launch direction but interpolate the rate down to zero.
#[derive(Clone, Copy)]
#[repr(C)]
struct Source {
    back: f64,
    z: f64,
    y: f64,
    vn: f64,
    reach: f64,
    up: f64,
    rate: f64,
    energy: f64,
    mixed: f64,
}
const EMPTY: Source = Source {
    back: 0.,
    z: 0.,
    y: 0.,
    vn: 0.,
    reach: 0.,
    up: 0.,
    rate: 0.,
    energy: 0.,
    mixed: 0.,
};
#[repr(C)]
#[derive(Clone, Copy)]
struct Frame {
    left: f64,
    n: f64,
    data: [Source; 112],
}
static mut HISTORY: [Frame; 48] = [Frame {
    left: 0.,
    n: 0.,
    data: [EMPTY; 112],
}; 48];
static mut TIME: f64 = 0.;
static mut FIRST: i32 = 0;
#[no_mangle]
pub unsafe extern "C" fn spray_history(q: f64, first: i32) -> *mut f64 {
    TIME = q;
    FIRST = first;
    core::ptr::addr_of_mut!(HISTORY).cast()
}
fn blend(a: Source, b: Source, f: f64) -> Source {
    let l = if a.vn > 0. { a } else { b };
    let r = if b.vn > 0. { b } else { a };
    Source {
        back: mix(l.back, r.back, f),
        z: mix(l.z, r.z, f),
        y: mix(l.y, r.y, f),
        vn: mix(l.vn, r.vn, f),
        reach: mix(l.reach, r.reach, f),
        up: mix(l.up, r.up, f),
        rate: mix(a.rate, b.rate, f),
        energy: mix(a.energy, b.energy, f),
        mixed: mix(a.mixed, b.mixed, f),
    }
}
fn source(u: f64, age: f64) -> Source {
    let stamp = unsafe { TIME } - age * 20.;
    let tick = floor(stamp) as i32;
    if tick < unsafe { FIRST } {
        return EMPTY;
    }
    let sample = |k: i32| {
        let p = unsafe { &HISTORY[k.rem_euclid(48) as usize] };
        let x = u / 1.25 - p.left;
        if x < 0. || x >= p.n - 1. {
            return EMPTY;
        }
        let i = x as usize;
        blend(p.data[i], p.data[i + 1], x - i as f64)
    };
    blend(sample(tick), sample(tick + 1), stamp - tick as f64)
}
fn fan(hit: Source, inward: bool) -> (f64, f64, f64) {
    if inward {
        (
            hit.vn * (0.355 + 0.51 * hit.back),
            -hit.vn * (0.31 + 0.42 * hit.back),
            hit.back,
        )
    } else {
        (hit.up, hit.reach, 0.24)
    }
}
// Aerated return plume. At the mouth only a small bore runs out.
// As the roof fails, spray from the jet impinges on the rear wall.
// Approximate run-up by a fraction of the incident head (drop ~2h),
// limited by the volume of recently mixed water. This is an envelope
// for contact, not an additional source of dense water in the solver.
struct Roller {
    height: f64,
    center: f64,
    rear: f64,
    front: f64,
}
impl Roller {
    fn new(h: f64, broken: f64, d: f64, mixed: f64) -> Self {
        let flood = 1. - exp(-2.6 * mixed / h.max(0.5));
        let surge = smooth(broken / 0.29) * (1. - smooth((broken - 0.48) / 0.50));
        let bore = smooth(broken / 0.56)
            * (1. - 0.32 * smooth((broken - 0.60) / 0.40))
            * (0.36 + 0.96 * flood);
        let runup = 2. * surge * (1. - sq(1. - flood));
        let rise = surge * smooth(flood * 2.5);
        // Lateral spreading and drainage. Narrow the tail with its
        // retained volume, leaving the old bubble rafts in the surface
        // layer. A fixed radius made both ends look like right angles.
        let alive = smooth((51. + d) / 28.);
        let reach = sqrt(alive * (1. - exp(-3.8 * broken))) * (0.71 + 0.44 * flood);
        let center = 0.27 * reach - 1.13 * rise;
        Self {
            height: h * bore.max(runup) * alive,
            center,
            rear: center - 0.08 - 0.91 * reach - 0.32 * rise,
            front: center + 0.09 + 1.01 * reach + 0.73 * rise,
        }
    }
    fn radius(&self, side: f64) -> f64 {
        if side < 0. {
            self.center - self.rear
        } else {
            self.front - self.center
        }
    }
    fn top(&self, span: f64) -> f64 {
        self.height * sqrt((1. - sq(span)).max(0.)) * smooth((1. - span.abs()) * 8.)
    }
}
#[no_mangle]
pub extern "C" fn roller_top(h: f64, broken: f64, d: f64, mixed: f64, z: f64) -> f64 {
    let p = Roller::new(h, broken, d, mixed);
    let dx = z - p.center;
    p.top(dx / p.radius(dx))
}
fn crest(r: &Column) -> Roller {
    let d = 0.85 + 0.13 * r.h;
    let mixed = 0.50 * source(r.u, 0.).mixed
        + 0.25 * (source(r.u - d, 0.).mixed + source(r.u + d, 0.).mixed);
    Roller::new(r.h, r.broken, r.d, mixed)
}
const RX: usize = 137;
const RZ: usize = 53;
const ROLL: usize = RX * RZ;
// Keep one snapshot for crest shedding. No readback from the GPU and
// no need to re-evaluate the full pressure surface for every droplet.
static mut ROLLER: [[f32; 5]; ROLL] = [[0.; 5]; ROLL];
#[no_mangle]
pub unsafe extern "C" fn spray_whitewater() {
    let s = render_frame();
    let t = s.t;
    for i in 0..RX {
        let x = -s.pocket - 51. + 51. * i as f64 / (RX - 1) as f64;
        let r = s.section(x, true).0;
        let plume = crest(&r);
        let h = plume.height;
        let scale = (h * 0.19).clamp(0.27, 1.25);
        let lip = sin(0.58 * r.u - 1.84 * t + 0.87 * sin(0.89 * r.u + 2.46 * t))
            + 0.42 * cos(1.76 * r.u + 1.6 * t);
        // Foam fans out along the leading edge. Its lobes travel down
        // the front at a fraction of the gravity wave speed.
        let speed = 0.89 * sqrt(9.81 * (0.25 + s.height * 0.29));
        let bore = 1.03 * r.rz;
        let bulge =
            0.24 * h.min(r.rz) * lip + 0.107 * r.rz * smooth(h / 1.1) * sin(0.34 * r.u + 0.94 * t);
        for j in 0..RZ {
            let k = j * RX + i;
            let a = PI * (j as f64 / (RZ - 1) as f64 - 0.5);
            let span = sin(a);
            let z0 = r.rz * (plume.center + plume.radius(span) * span) + bulge * (0.6 + 0.4 * span);
            let z = r.rz + r.shift + z0;

            let skin = water_at(x, z);
            let flow = a * bore - t * speed;
            let eddy =
                sin(0.91 * r.u + 0.46 * flow + 1.58 * t) + 0.62 * cos(1.38 * flow - 0.52 * r.u);
            let folds = sin(1.57 * r.u + 1.08 * flow + eddy)
                + 0.72 * cos(2.25 * r.u - 1.64 * flow + 1.2 * eddy)
                + 0.41 * sin(4.13 * r.u - 2.22 * flow);
            let lift = plume.top(span);
            let rag = scale * (0.34 * eddy + 0.20 * folds) * smooth(lift / scale);
            let y0 = lift + rag;
            // Empty or spent parts of the grid must be below the
            // local trough, including in deep crossing chop. Boundaries
            // also carry zero optical thickness in the fragment shader.
            let y = y0 - 0.06 - (1. - smooth(lift / 0.75)) * (0.34 + (-skin).max(0.));
            let gap = y - skin;
            let ambient = if gap > 0. {
                crate::sea::layer_sample(r.u, z0).3
            } else {
                0.
            };
            pos(k, x, y, z);
            fx(k, gap, lift, 0.5 + 0.25 * folds, ambient);
            ROLLER[k] = [x as f32, y as f32, z as f32, gap as f32, z0 as f32];
        }
    }
    for j in 0..RZ {
        for i in 0..RX {
            let k = j * RX + i;
            let l = POS[if i == 0 { k } else { k - 1 }];
            let r = POS[if i == RX - 1 { k } else { k + 1 }];
            let b = POS[if j == 0 { k } else { k - RX }];
            let t = POS[if j == RZ - 1 { k } else { k + RX }];
            let dy = t[1] - b[1];
            let dz = t[2] - b[2];
            let dx = r[0] - l[0];
            let nx = (dy * (r[2] - l[2]) - dz * (r[1] - l[1])) as f64;
            let ny = (dz * dx) as f64;
            let nz = (-dy * dx) as f64;
            let len = sqrt(sq(nx) + sq(ny) + sq(nz) + 1e-12);
            plane(k, nx / len, ny / len, nz / len);
        }
    }
}
#[no_mangle]
pub unsafe extern "C" fn spray_splash(contacts: usize) -> usize {
    let s = render_frame();
    let x0 = floor(s.travel / 0.32) - 112.;
    let mut count = 0;
    for i in 0..225 {
        let u = (x0 + i as f64) * 0.32;
        let x = u - s.travel;
        let r = s.section(x, false).0;
        let border = smooth(i.min(224 - i) as f64 / 9.);
        let seed = s.t / 0.046 + (x0 + i as f64) * 0.618;
        for j in 0..44 {
            let age = (j as f64 + seed - floor(seed)) * 0.046;
            let hit = source(u, age);
            if hit.rate < 0.004 {
                continue;
            }
            let born = s.t - age;
            let rip = 0.57 * sin(2.4 * u + 5.1 * born) + 0.43 * sin(6.9 * u - 8.2 * born);
            for inward in [false, true] {
                let (v, w, fraction) = fan(hit, inward);
                let q = hit.rate * fraction;
                if age > 2. * v / 9.81 + 0.36 {
                    continue;
                }
                let z = r.rz + r.shift + (hit.z + age * w * (1. + 0.082 * rip));
                let y = hit.y + age * (v * (1. + 0.105 * rip) - 4.905 * age);
                let level = water_at(x, z);
                let clear = y - level;
                if clear < -0.4 {
                    continue;
                }
                let fade = border
                    * smooth((43 - j) as f64 / 4.)
                    * smooth((2. * v / 9.81 + 0.36 - age) / 0.35);
                pos(count, x, (level + 0.005).max(y), z);
                fx(
                    count,
                    age,
                    fade * q / (q + 0.28),
                    clear + 0.055,
                    (v - 9.81 * age).abs() / hit.vn,
                );
                count += 1;
            }
        }
    }
    for i in 0..contacts {
        let [x, y, z, speed, wet] = crate::sea::contact(i);
        let u = x + s.travel;
        let pulse = 0.53 + 0.31 * sin(1.29 * u - 5.1 * s.t) + 0.16 * sin(3.74 * u + 2.49 * s.t);
        for j in 0..7 {
            let j = j as f64;
            let f = fract(s.t * 4.8 + u * 0.39 + j / 7.);
            let age = (0.116 + 0.22 * pulse) * f;
            let spread = sin(1.7 * u + 4.13 * j + 2.1 * s.t);
            let rise = age * (speed * (0.275 + 0.12 * spread) - 4.905 * age);
            let drift = speed * age * (0.16 + 0.22 * sin(3.74 * u - j * 4.1 + s.t));
            let intensity = wet
                * (0.28 + 0.68 * pulse)
                * (1. - f * f)
                * (speed / 18.).min(1.)
                * smooth((38. - x.abs()) / 6.);
            pos(count, x + 0.12 * spread, y + rise, z + drift);
            fx(count, age, intensity, rise + 0.14, 0.84);
            count += 1;
        }
    }
    count
}
// Wake samples are fixed in the rail frame at release. Unlike the surface,
// the droplets accelerate towards the apparent wind after detachment.
#[no_mangle]
pub unsafe extern "C" fn spray_tails(
    n: usize,
    hz: f64,
    length: f64,
    beam: f64,
    air_x: f64,
    air_z: f64,
) {
    let s = render_frame();
    for i in 0..2400 {
        let [a, b, c, d, e, f, g] = SEED[i];
        let mist = i < 220;
        let side = if b < 0.5 { 1. } else { -1. };
        let duration = 1. / (1.7 + g * 1.35);
        let phase = fract(a + s.t / duration);
        let age = phase * duration;
        let u = (age - INPUT[0][0]) * hz;
        let j = floor(u) as usize;
        if u < 0. || j >= n || INPUT[j][1] == 0. || (INPUT[j][2] == 0. && INPUT[j][3] == 0.) {
            FX[i] = [0.; 4];
            POS[i] = [0.; 3];
            continue;
        }
        let [_, edge, strength, fan, bank, push, mast, broad, forward, speed, co, si, line, x, angle, skew, radius, water_x, water_up, ..] =
            INPUT[j];
        let rear = crate::wake::rear(j);
        let next_index = (j + 1).min(n - 1);
        let next = if crate::wake::rear(next_index) == rear { INPUT[next_index] } else { INPUT[j] };
        let k = u - j as f64;
        let peel = fan * if bank * side < 0. { 1. } else { 0.14 };
        let bias = side * push;
        let station = if mast != 0. {
            -0.32
        } else {
            length * (broad * (e - 0.5) * 0.85 - (1. - broad) * forward * (0.08 + 0.37 * e))
        };
        let drag = if mist {
            6. + 5. * g
        } else {
            0.55 + 2.4 * (1. - f)
        };
        let flight = (1. - exp(-drag * age)) / drag;
        let spread = if mast != 0. {
            0.23 + 0.09 * speed * f
        } else {
            0.26 + peel * (2.4 + 4.9 * c)
                + 2.5 * f
                + 2.6 * bias.max(0.)
                + broad * (0.32 + 0.52 * speed)
        };
        let fan = side * ((if mast != 0. { 0.021 } else { beam * 0.9 }) + flight * spread);
        let dx = (station * co - fan * si) / line;
        let x = mix(x, next[13], k) + dx;
        let angle = mix(angle, next[14], k) + (station * si + fan * co - dx * skew) / radius;
        let r = s.section(x, rear).0;
        let ((ny, nz), (y, z)) = if rear {
            let z = (PI - angle) * 10.;
            let (y, slope) = r.shoulder(z, s.t - 1.);
            let ny = 1. / hypot(1., slope);
            ((ny, -ny * slope), (y, z + r.rz + r.shift))
        } else {
            (normal(angle, &r), r.profile(angle, s.t, s.dev))
        };
        let height = 0.03
            + 4.905
                * age
                * (duration - age)
                * (0.32 + c * c + peel * (1.1 + 3.2 * d))
                * (1. + 1.6 * bias.max(0.) + 0.65 * broad);
        pos(
            i,
            x + (air_x - water_x) * (age - flight),
            y + height * ny,
            z + height * nz + (air_z + water_up * ny) * (age - flight),
        );
        let opacity = (strength + peel).min(1.)
            * edge
            * (1. + 0.7 * peel)
            * (1. - pow(phase, 1.47))
            * if mist { 0.62 } else { 0.98 }
            * sat(1. + 0.94 * bias);
        let size = if mist {
            0.19 + 0.34 * phase * c + peel * 0.33
        } else {
            0.006 + 0.044 * f * f + peel * 0.03
        };
        fx(i, size, opacity, 0.50 + 0.48 * g, a)
    }
}
// A skin of secondary spray on the moving roller. Sample only the part
// protruding from the main wave, weighted by exposed height. Anchor the
// seeds in the beach frame to avoid motion through the foam as we pan.
#[no_mangle]
pub unsafe extern "C" fn spray_roller() -> usize {
    let s = render_frame();
    let mut count = 0;
    for i in 0..4100 {
        let [a, b, c, d, e, f, g] = SEED[i];
        let u = fract(a + (s.pocket - s.travel) / 51.) * (RX - 1) as f64;
        let surge = i % 4 == 0;
        let edge = i % 4 == 1;
        let fine = i >= 3160;
        let v = (if edge {
            0.83 + 0.057 * b
        } else {
            0.21 + b * 0.75
        }) * (RZ - 1) as f64;
        let col = u as usize;
        let row = v as usize;
        let k = row * RX + col;
        let sample = |j: usize| {
            let line = |q: usize| mix(ROLLER[q][j] as f64, ROLLER[q + 1][j] as f64, fract(u));
            mix(line(k), line(k + RX), fract(v))
        };
        let exposed = sample(3);
        if exposed <= 0. {
            continue;
        }
        let x = sample(0);
        let z = sample(2);
        let speed = sqrt(9.81 * (exposed + 0.35));
        let (_, ux, uz, air) = crate::sea::layer_sample(x + s.travel, sample(4));
        let scale = speed * 0.14;
        let duration = 0.54 + 0.47 * g;
        let phase = fract(c + s.t / duration);
        let age = phase * duration;
        let drag = if surge || fine { 0.59 } else { 1.5 + 1.12 * f };
        let flight = (1. - exp(-drag * age)) / drag;
        let vz = speed * (0.16 + 0.58 * d) + 0.22 * uz + if edge { 2.6 + 1.13 * g } else { 0. };
        let rise = flight
            * (speed * (0.24 + 0.55 * f + if surge { 0.31 } else { 0. } + 0.07 * air)
                + 9.81 / drag)
            - age * 9.81 / drag;
        let height = rise + 0.07;
        let opacity = sin(PI * phase) * smooth(exposed / 0.7) * smooth((height + 0.32) / 0.7);
        if opacity <= 0. {
            continue;
        }
        let size = if fine {
            0.032 + 0.19 * g * g
        } else if edge {
            1.12 + 1.57 * g + 0.97 * phase
        } else {
            (0.88 + 1.39 * phase) * (0.86 + 1.4 * e) * scale
        };
        let px = x + (speed * (g - 0.5) * 0.62 + 0.32 * ux) * flight;
        let pz = z + vz * flight;
        let py = sample(1) + height;
        if py < water_at(px, pz) {
            continue;
        }
        pos(count, px, py, pz);
        plane(count, 1., 0., height + 0.27 * size);
        fx(
            count,
            size,
            0.82 * opacity,
            0.39 + 0.42 * d + 0.21 * phase,
            a,
        );
        count += 1;
    }
    count
}
// Reconstruct a moving launch at the original age of each droplet,
// then integrate the linear air drag and gravity analytically.
#[no_mangle]
pub unsafe extern "C" fn spray_rim(wind: f64, spill: bool) {
    let s = render_frame();
    let t = s.t;
    for i in 0..4400 {
        let [a, b, c, d, e, f, g] = SEED[i];
        let mist = i < 1620;
        let x = if spill {
            fract(a - s.travel / 120.) * 120. - 60.
        } else {
            fract(a + (s.pocket - s.travel) / 52.) * 52. - 26. - s.pocket
        };
        let phase = fract(t * (1.11 + c * 0.62) + d);
        let age = phase / (1.11 + c * 0.62);
        let mut launch = s;
        launch.t = t - age;
        if !spill {
            launch.pocket += age * if s.preview { 1.5 } else { 11.6 } * s.dev
        }
        let r = launch.section(x, false).0;
        let k = r.breaking;
        let fringe = if spill {
            sat((60. - x.abs()) * 0.083)
        } else {
            sat((26. - r.d.abs()) * 0.24)
        };
        let (mut opacity, mut size, px, mut y, z);
        if i % 3 == 0 || (!spill && mist) {
            let (py, pz) = r.bare(PI, launch.t, s.dev);
            let gust = sat(0.48
                + 0.29 * sin(1.31 * r.u - t * 2.4)
                + 0.17 * sin(3.87 * r.u + 2.11 * t)
                + 0.23 * k);
            let drift = age * (1.4 + 4.1 * gust) * (1. + wind * 0.75);
            // Start the wind plume at the upper boundary of the
            // aerated crown, including the raised reef slab.
            let crown = if spill {0.94 * k} else {r.crown(launch.t)};
            y = py
                + (0.12 + crown + age * (1.45 + 2.9 * f + (1.3 + 2.1 * k + 3.4 * wind) * gust)
                    - 4.905 * age * age);
            px = x + drift * (0.5 + g);
            z = pz + (1.85 * e - drift * (0.38 + e));
            size = if mist {
                0.73 + age * (2.42 + 1.53 * wind) + g * 0.48
            } else {
                0.019 + 0.078 * f
            };
            opacity = sat(0.24 + 1.86 * k)
                * gust
                * (1. - pow(phase, 2.4))
                * if mist { 0.83 } else { 0.96 }
                * if spill {
                    fringe
                } else {
                    fringe
                };
        } else {
            let (py, pz) = r.bare(r.edge - 0.075 * f, launch.t, s.dev);
            let sheet = sat((r.edge - 3.22) * 1.2);
            let rate = if mist { 2.2 } else { 0.64 };
            let flight = (1. - exp(-rate * age)) / rate;
            let lift = (0.45 + 5.4 * c * f) * (1. - 0.65 * sheet) - sheet * (r.edge - 3.14) * 6.15;
            let v = if mist { 2.4 } else { 0.7 };
            y = py + (0.22 * (c - 0.5) + (lift + 9.81 / rate) * flight - age * 9.81 / rate);
            px = x + (age * v + (3. * (g - 0.5) - v) * flight);
            z = pz + ((0.4 + 2.9 * e) * flight + 0.31 * b - 0.14);
            let fade = if spill {
                fringe * sat((y + 0.25) * 4.)
            } else {
                fringe
            };
            opacity =
                fade * sat(0.25 + s.dev) * (1. - phase * phase) * if mist { 0.54 } else { 0.94 };
            size = if mist {
                0.43 + f * 0.69 + age * 1.15
            } else {
                0.013 + 0.078 * f
            }
        }
        if spill && mist {
            let gust =
                sat(0.51 + 0.29 * sin(r.u * 0.48 - t * 1.95) + 0.31 * sin(r.u * 1.17 + t * 0.87));
            y += 0.21 + age * (1.08 + 2.55 * gust + 1.25 * k);
            size *= 1.64 + 0.28 * k;
            opacity = sat(opacity + 0.47 * gust * (1. - phase) * fringe)
        }
        if spill {
            opacity *= sat((r.h - 0.5) / 5.) * (0.12 + 0.88 * sat(1.35 * k))
        } else if opacity > 0. && y < r.h {
            opacity *= smooth((y - water_at(px, z)) / 0.25)
        }
        pos(i, px, y, z);
        fx(i, size, opacity, 0.65 + 0.31 * c, g);
    }
}
unsafe fn eddy(addr: usize, offset: f64, r: &Column) -> (f64, f64) {
    let x = (r.d - offset) * 4.;
    let y = (r.edge * 7. + 10.) * 4.;
    if addr == 0 || x < 1. || x >= 254. || y < 1. || y >= 190. {
        return (0., 0.);
    }
    let u = fract(x);
    let v = fract(y);
    let data = core::slice::from_raw_parts(addr as *const f32, 256 * 192 * 4);
    let i = 4 * (x as usize + y as usize * 256);
    let f = |k: usize| {
        mix(
            mix(data[k] as f64, data[k + 4] as f64, u),
            mix(data[k + 1024] as f64, data[k + 1028] as f64, u),
            v,
        )
    };
    (f(i), f(i + 1))
}
#[no_mangle]
pub unsafe extern "C" fn spray_curtain(spill: bool, addr: usize, offset: f64) {
    let s = render_frame();
    let t = s.t;
    for i in 0..1800 {
        let [a, b, c, d, e, f, g] = SEED[i];
        let center = if spill {-3.} else {-s.pocket};
        let x = fract(d - (s.travel + center) / 42.) * 42. - 21. + center;
        let age = 0.38 * fract(t / 0.38 + a);
        let mut past = s;
        past.t -= age;
        if !spill { past.pocket += age * if s.preview { 1.5 } else { 11.6 } * s.dev; }
        let r = past.section(x, false).0;
        let surf = !spill && r.edge > PI;
        let angle = if surf {PI + (r.edge - PI).min(1.82) * (1. - b*b*b*g)} else {r.edge - 0.015 * b};
        let (py, pz) = r.profile(angle, past.t, s.dev);
        let fall = sat((r.edge - 3.14) / 1.5);
        let cluster = 0.5 + 0.3 * sin(4. * r.u + 3. * t) + 0.2 * sin(r.u * 12. - 7. * t);
        let (u, v) = eddy(addr, offset, &r);
        let x1 = x + age * (2.3 * (b - 0.5) + u);
        // Spray from the ventilated side of the turning sheet.
        // Advect along its flight tangent with a smaller normal velocity
        // for bursting bubbles. Previously the entire source was inside
        // the mesh, falling vertically from the inner branch.
        let (y,z) = if surf {
            let flight = sqrt(1.16*r.h/9.81);
            let vy = -9.81 * flight * (angle-PI);
            let vz = r.jet_slope()/flight;
            let speed = hypot(vy,vz).max(0.1);
            let incoming = r.liquid_flux()/speed;
            let skin = 0.10 + 1.7 * incoming;
            let depth = skin + (r.crown(past.t)-skin)*(1.-smooth((angle-PI)/1.87));
            let eject = depth * (0.72 + 0.56*e) + age*(0.5+3.4*f*cluster);
            (py + eject*vz/speed + age*(vy+v+1.45*(c-0.29)-4.905*age),
             pz - eject*vy/speed + age*(vz+1.5*e))
        } else {
        let y = py
            + (0.075 + (c - 0.5) * 0.32 + age * (0.25 - 3.3 * fall * cluster + v)
                - 4.905 * age * age);
        let z = pz + ((e - 0.6) * (0.55 + age * 1.3) + age * 2.1);
        (y,z)
        };
        let mut fade = sat((21. - (x - center).abs()) * 0.32) * sat(1. - age / 0.38);
        if surf {fade *= smooth(r.breaking*1.6);}
        if spill {
            fade *= sat((y + 0.28) * 3.)
        } else if fade > 0. && y < r.h {
            fade *= smooth((y - water_at(x1, z)) / 0.2)
        }
        let size = if i < 1000 {
            0.24 + 0.42 * f + 0.45 * age
        } else {
            0.032 + e * 0.10
        };
        pos(i, x1, y, z);
        fx(
            i,
            size,
            if spill { r.breaking } else { s.dev }
                * fade * (0.42 + 0.74 * cluster)
                * if surf && i < 1000 {0.21} else {1.},
            0.64 + 0.35 * b,
            a,
        )
    }
}
// Reconstruct a source on the *past* spilling face and advance the
// entrained foam in the launch tangent frame. The down-slope speed
// depends on drop from the crown. Dense clumps travel farther than fine
// spindrift under linear air drag. The coherent spill beneath is optically
// thin near the breaking front, so these parcels supply its moving edge.
#[no_mangle]
pub unsafe extern "C" fn spray_front(wind: f64) -> usize {
    let s = render_frame();
    let mut count = 0;
    for i in 0..4150 {
        let [a, b, c, d, e, f, g] = SEED[i];
        // Keep resolution high near the rider, avoid a cut at the sides.
        let limit = if i % 3 == 0 { 116. } else { 49. };
        let x = (fract(c - s.travel / (2. * limit)) - 0.5) * (2. * limit);
        let duration = 0.64 + 0.75 * b;
        let phase = fract(a + s.t / duration);
        let age = phase * duration;
        let mut launch = s;
        launch.t -= age;
        let (r, time) = launch.section(x, false);
        if r.breaking <= 0.001 || r.h < 0.48 {
            continue;
        }
        let (front, core) = spill_edge(&r, launch.t, time);
        let skin = i % 5 < 2;
        let mist = i % 4 == 1;
        let fine = i >= 3080;
        let span = PI - core;
        let path = if skin { e } else { 0.018 + 0.17 * e * e };
        let angle = front + path * (PI - front);
        let (ny, nz) = normal(angle, &r);
        let (y, z) = r.profile(angle, launch.t, launch.dev);
        let height = (2. * r.h - y).max(0.);
        let weight = smooth(r.breaking * 1.9) * smooth(span * 1.4);
        let speed = sqrt(2. * 9.81 * (height + 0.24 * r.h));
        let fall = (0.36 + 0.42 * g) * speed;
        let spread = sqrt(9.81 * r.h) * (0.22 + 0.42 * f);
        let launch_depth = (1.14 + 1.64 * r.breaking) * (1. - 0.64 * path) * weight;
        let drag = if mist {
            2.8
        } else if fine {
            0.47
        } else {
            1.21
        };
        let flight = (1. - exp(-drag * age)) / drag;
        let gravity = 9.81 * (age - flight) / drag;
        let shift = flight * spread + launch_depth;
        let run = flight * fall;
        // Leading foam is limited by the current wet patch. The
        // projection is a local collision estimate for these tracers.
        let px = x + flight * 0.37 * (d - 0.5) * speed + (age - flight) * wind * 1.8;
        let py = y + ny * shift - nz * run - gravity;
        let pz = z + nz * shift + ny * run - (age - flight) * 2.8 * wind;
        let clearance = shift - ny * gravity;
        if clearance <= 0. || py < -0.35 {
            continue;
        }
        let fade = smooth((limit - x.abs()) / (0.2 * limit))
            * weight
            * smooth(phase * 5.)
            * smooth((1. - phase) * 3.7)
            * smooth((py + 0.35) * 1.5);
        let diameter = if fine {
            0.14 + 0.63 * g * g
        } else if mist {
            1.75 + 3.12 * d + 2.63 * phase
        } else {
            (1.69 + 2.92 * d + 0.85 * phase) * if skin { 1.41 } else { 1. }
        };
        let strength = if fine {
            0.98
        } else if mist {
            0.53
        } else {
            0.83
        };
        plane(count, ny, nz, clearance);
        pos(count, px, py, pz);
        fx(
            count,
            diameter,
            fade * strength,
            0.29 + 0.46 * phase + 0.22 * g,
            f,
        );
        count += 1;
    }
    count
}
// Impact tracers share the same delayed launch field as the splash sheet.
// Four fixed visual populations: spray, low rolling clumps, short bursts,
// dense return. Their optical weights don't inject mass into the model.
#[no_mangle]
pub unsafe extern "C" fn spray_impacts(wind: f64, cross: bool) -> usize {
    let s = render_frame();
    let mut count = 0;
    let center = if cross {
        0.
    } else {
        (3. - s.pocket).clamp(-22., 0.)
    };
    for i in 0..2800 {
        let [a, b, c, d, e, f, g] = SEED[i];
        let (life, jitter, drag, width, spread, lift) = match i {
            0..=855 => (0.76, 0.68, 0.61, 0.40, 0.76, 0.56),
            856..=1071 => (1.22, 0.68, 0., 0., 0., 0.),
            1072..=2351 => (0.24, 0.34, 1.44, 0.72, 1.96, 0.83),
            _ => (1.25, 0.38, 0.09, 0.2, 0.26, 0.23),
        };
        let fine = matches!(i,456..=855|1900..=2351|2680..);
        let dense = i >= 2352;
        let burst = (1072..2352).contains(&i);
        let low = (856..1072).contains(&i);
        let inward = dense || i % 4 == 0;
        let period = life + jitter * b;
        let drag = if fine && !dense { 0.23 } else { drag };
        let side = (f - 0.5) * width;
        let reach = 1. + (d - 0.5) * spread;
        let up = (1. + (e - 0.5) * lift) * if fine { 1.12 } else { 1. };
        let width = if dense { 28. } else { 52. };
        let middle = if dense { 0. } else { center };
        let dx = width * (fract(c - (s.travel + middle) / width) - 0.5);
        let x = dx + middle;
        let u = x + s.travel;
        let phase = fract(a + s.t / period);
        let age = period * phase;
        let hit = source(u, age);
        if hit.energy <= 0. {
            continue;
        }
        let fade = smooth((width / 2. - dx.abs()) / 5.)
            * smooth(age / if burst { 0.04 } else { 0.085 })
            * smooth((1. - phase) / 0.28);
        let (ox, z, y, gap, size, opacity, key);
        let mut energy = hit.energy;
        if low {
            let k = age * hit.reach * (0.35 + 0.84 * d);
            let (_, flow, w, air) = crate::sea::layer_sample(u, hit.z + k);
            if air < 0.01 {
                continue;
            }
            ox = x + age * (0.55 * flow + 1.3 * (f - 0.5));
            let local = s.section(ox, false).0;
            let dz = hit.z + k + 0.42 * age * w;
            z = local.rz + local.shift + dz;
            gap = (0.03 + 0.38 * e * air) * sin(PI * phase);
            y = water_at(ox, z) + gap;
            size = 0.48 + 1.5 * air * (0.3 + g);
            opacity = 0.74 * air;
            key = 0.36 + 0.42 * e
        } else {
            let (v, w, fraction) = fan(hit, inward);
            let probability = if inward { 0.25 } else { 0.75 };
            energy *= if dense {
                2.6 * sq(fraction)
            } else {
                fraction / (0.32 * probability)
            };
            let flight = (1. - exp(-drag * age)) / drag;
            let sideways = side * hit.vn;
            let forward = reach * w;
            let up = up * v;
            ox = x + sideways * flight + 1.4 * wind * (age - flight);
            let local = s.section(ox, false).0;
            let dz = hit.z + forward * flight - (0.6 + wind) * (age - flight);
            z = local.rz + local.shift + dz;
            y = hit.y + 0.045 + (up + 9.81 / drag) * flight - age * 9.81 / drag;
            gap = y - water_at(ox, z);
            if gap <= 0. {
                continue;
            }
            let spread = if dense {
                1.
            } else {
                0.84 + 0.84 * smooth(hit.rate * hit.vn / 100.)
            };
            size = if fine {
                0.026 + 0.106 * g * g
            } else {
                (0.52 + 1.57 * g * g + 0.9 * age) * if burst { 0.8 } else { 1. } * spread
            };
            opacity = if fine {
                1.
            } else {
                0.84 * (1. - 0.35 * phase) * smooth(gap / 0.16)
            };
            key = (if fine { 0.69 } else { 0.58 }) + 0.28 * e;
        }
        let strength = energy / (energy + 120.);
        pos(count, ox, y, z);
        plane(count, 1., 0., gap);
        fx(count, size, fade * strength * opacity, key, a);
        count += 1;
    }
    // Turbulent upwash where the collapsing jet violently displaces
    // the trough. Reconstruct each packet at its original launch time
    // so the larger lobes stay behind as the break runs down the line.
    // Subsamples are passive tracers of the existing outward jet.
    // The sampled speed is bounded by the incident normal speed.
    for i in 2800..4150 {
        let [a, b, c, d, e, f, g] = SEED[i];
        let life = 0.29 + 0.86 * d;
        let phase = fract(b + s.t / life);
        let age = phase * life;
        let width = if i % 4 == 0 { 56. } else { 28. };
        let origin = if cross { 0. } else { -s.pocket - 4. };
        let dx = width * (fract(a - (s.travel + origin) / width) - 0.5);
        let x = origin + dx;
        let u = x + s.travel;
        let hit = source(u, age);
        if hit.rate < 0.01 || hit.vn < 0.1 {
            continue;
        }
        // Use energy per unit time and frontage to modulate the
        // optical depth; larger drops resist the headwind longer.
        let impulse = hit.rate * hit.vn;
        let power = hit.energy / (hit.energy + 142.);
        let born = s.t - age;
        let swirl = 0.62 * sin(1.53 * u + 6.41 * born) + 0.38 * sin(3.42 * u - 6.05 * born);
        let lift = hit.vn * (0.38 + 0.24 * e + 0.11 * swirl);
        let out = hit.reach * (0.24 + 1.18 * f);
        let side = hit.vn * ((g - 0.5) * 0.37 + 0.13 * swirl);
        let drag = 0.56 + 1.81 * (1. - d);
        let flight = (1. - exp(-drag * age)) / drag;
        let px = x + flight * side + 1.67 * wind * (age - flight);
        let py = hit.y + flight * lift - 9.81 * (age - flight) / drag;
        let r = s.section(px, false).0;
        let pz = r.rz + r.shift + hit.z + flight * out - 1.63 * wind * (age - flight);
        let gap = py - water_at(px, pz);
        if gap < 0. {
            continue;
        }
        let fade = smooth((width * 0.5 - dx.abs()) / 5.)
            * smooth(phase * 5.2)
            * smooth((1. - phase) * 2.7)
            * smooth(gap / 0.22);
        let fine = i % 3 == 0;
        let radius = if fine {
            0.039 + 0.115 * g * g
        } else {
            (0.47 + 1.44 * c * c + 1.16 * age) * (0.46 + 0.79 * smooth(impulse / 84.))
        };
        pos(count, px, py, pz);
        plane(count, 1., 0., gap);
        fx(
            count,
            radius,
            fade * power * if fine { 0.96 } else { 0.68 },
            0.38 + 0.42 * e + 0.21 * phase,
            c,
        );
        count += 1;
    }
    count
}
