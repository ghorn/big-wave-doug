// Spray is passive. Inputs are snapshots of the same water, wake, and
// impact grids used by the rider. Reuse the staging buffers per draw.
use crate::math::{mix, sat, smooth, sq};
use crate::sea::{jet_time, water_at, Column, UpperPoint, REEF_RUN};
use crate::{cos, exp, floor, hypot, pow, sin, sqrt};
use core::f64::consts::PI;
const CAP: usize = 22200;

// Sparse material cells staged from committed JS momentum. Cell indices
// refer to the centres of the same along-crest and release-time bins.
// Rows are sorted by (along, release); history is sorted by detach gate.
const FEEDBACK_CELLS: usize = 512;
const FEEDBACK_SAMPLES: usize = 8192;
static mut FEEDBACK_ROWS: [[i32; 4]; FEEDBACK_CELLS] = [[0; 4]; FEEDBACK_CELLS];
static mut FEEDBACK_HISTORY: [[f32; 4]; FEEDBACK_SAMPLES] =
    [[0.; 4]; FEEDBACK_SAMPLES];
static mut FEEDBACK_PROBE: [f64; 3] = [0.; 3];

#[derive(Clone, Copy)]
struct Feedback {
    count: usize,
    width: f64,
    release: f64,
    shift_x: f64,
    shift_t: f64,
    a0: i32,
    a1: i32,
    b0: i32,
    b1: i32,
}
static mut FEEDBACK: Feedback = Feedback {
    count: 0, width: 1., release: 1., shift_x: 0., shift_t: 0.,
    a0: 0, a1: 0, b0: 0, b1: 0,
};

#[no_mangle]
pub extern "C" fn spray_feedback_rows() -> *mut i32 {
    core::ptr::addr_of_mut!(FEEDBACK_ROWS).cast()
}
#[no_mangle]
pub extern "C" fn spray_feedback_history() -> *mut f32 {
    core::ptr::addr_of_mut!(FEEDBACK_HISTORY).cast()
}
#[no_mangle]
pub unsafe extern "C" fn spray_feedback(count: usize, width: f64, release: f64, shift_x: f64, shift_t: f64) {
    let count = count.min(FEEDBACK_CELLS);
    FEEDBACK.count = count;
    if count == 0 {
        return;
    }
    let mut bounds = [i32::MAX, i32::MIN, i32::MAX, i32::MIN];
    for i in 0..count {
        let [a, b, _, _] = FEEDBACK_ROWS[i];
        bounds = [bounds[0].min(a), bounds[1].max(a), bounds[2].min(b), bounds[3].max(b)];
    }
    FEEDBACK = Feedback { count, width, release, shift_x, shift_t,
        a0: bounds[0], a1: bounds[1], b0: bounds[2], b1: bounds[3] };
}

#[inline]
unsafe fn feedback_cell(a: i32, b: i32, born: f64, n: usize) -> [f64; 3] {
    let (mut lo, mut hi) = (0, n);
    while lo < hi {
        let m = (lo + hi) / 2;
        let [u, t, _, _] = FEEDBACK_ROWS[m];
        if (u, t) < (a, b) { lo = m + 1 } else { hi = m }
    }
    if lo == n || FEEDBACK_ROWS[lo][0] != a || FEEDBACK_ROWS[lo][1] != b {
        return [0.; 3];
    }
    let [_, _, from, len] = FEEDBACK_ROWS[lo];
    let from = from as usize;
    let (mut lo, mut hi) = (from, from + len as usize);
    while lo < hi {
        let m = (lo + hi) / 2;
        if FEEDBACK_HISTORY[m][0] as f64 <= born + 1e-7 { lo = m + 1 } else { hi = m }
    }
    if lo == from {
        return [0.; 3];
    }
    let [_, x, y, z] = FEEDBACK_HISTORY[lo - 1];
    [x as f64, y as f64, z as f64]
}

#[inline]
unsafe fn feedback_velocity(u: f64, release: f64, born: f64) -> [f64; 3] {
    let p = FEEDBACK;
    if p.count == 0 {
        return [0.; 3];
    }
    let x = (u - p.shift_x) / p.width - 0.5;
    let y = (release - p.shift_t) / p.release - 0.5;
    if x <= (p.a0 - 1) as f64 || x >= (p.a1 + 1) as f64
        || y <= (p.b0 - 1) as f64 || y >= (p.b1 + 1) as f64 {
        return [0.; 3];
    }
    let (a, b) = (floor(x) as i32, floor(y) as i32);
    let (s, t) = (x - a as f64, y - b as f64);
    let mut result = [0.; 3];
    for (i, f) in [(a, 1. - s), (a + 1, s)] {
        for (j, g) in [(b, 1. - t), (b + 1, t)] {
            if f * g == 0. {
                continue;
            }
            let cell = feedback_cell(i, j, born, p.count);
            for k in 0..3 {
                result[k] += f * g * cell[k];
            }
        }
    }
    result
}

#[no_mangle]
pub unsafe extern "C" fn spray_feedback_probe(u: f64, release: f64, born: f64) -> *const f64 {
    FEEDBACK_PROBE = feedback_velocity(u, release, born);
    core::ptr::addr_of!(FEEDBACK_PROBE).cast()
}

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
fn fract(x: f64) -> f64 {
    x - floor(x)
}

use crate::shape::render_frame;
fn flat(a: f64, r: &Column) -> (f64, f64, f64) {
    let base = r.flat_base();
    let run = r.flat_run(a);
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
        let z = r.back_scale();
        let m = sq(z / (r.width + r.arc));
        let w = 1. / (1. + 0.5 * d * d);
        let y = 2. * r.h * exp(-0.25 * d * d * (m + (1. - m) * w));
        (z, -0.5 * d * y * (m + (1. - m) * w * w))
    } else if a > PI {
        (
            -r.parcel(a - PI).stretch * crate::sea::jet_time(r.h),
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
        let x = u / crate::water::LAYER_DX - p.left;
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
pub unsafe extern "C" fn spray_whitewater() -> f64 {
    let s = render_frame();
    let t = s.t;
    // Keep the existing empirical travel scale but use the nominal set
    // height. Multiplying the changing local speed by the full clock
    // causes a spurious t * dc/dt drift of the entire skin.
    // One analytic phase also supports seeks, independent of frame rate.
    let phase = t * 0.89 * sqrt(9.81 * (0.25 + 2. * s.head * 0.29));
    let rows: [[f64; 4]; RZ] = core::array::from_fn(|j| {
        let angle = PI * (j as f64 / (RZ - 1) as f64 - 0.5);
        let span = sin(angle);
        [angle, span, sqrt((1. - sq(span)).max(0.)), smooth((1. - span.abs()) * 8.)]
    });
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
        let bore = 1.03 * r.rz;
        let bulge =
            0.24 * h.min(r.rz) * lip + 0.107 * r.rz * smooth(h / 1.1) * sin(0.34 * r.u + 0.94 * t);
        let water = crate::sea::water_column(x);
        for (j, [a, span, profile, taper]) in rows.iter().copied().enumerate() {
            let k = j * RX + i;
            let z0 = r.rz * (plume.center + plume.radius(span) * span) + bulge * (0.6 + 0.4 * span);
            let z = r.rz + r.shift + z0;

            let skin = water.at(z);
            let flow = a * bore - phase;
            let eddy =
                sin(0.91 * r.u + 0.46 * flow + 1.58 * t) + 0.62 * cos(1.38 * flow - 0.52 * r.u);
            let folds = sin(1.57 * r.u + 1.08 * flow + eddy)
                + 0.72 * cos(2.25 * r.u - 1.64 * flow + 1.2 * eddy)
                + 0.41 * sin(4.13 * r.u - 2.22 * flow);
            let lift = h * profile * taper;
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
    phase
}
#[no_mangle]
pub unsafe extern "C" fn spray_splash(contacts: usize) -> usize {
    let s = render_frame();
    // Keep the impact bank in fixed beach coordinates, even when the
    // surfer races far ahead. The crossing wave at The Wedge needs
    // a wider bank for the return off the jetty. Its two fronts can
    // land ~40 m apart. Keep the same sample budget and scale optical
    // input by station spacing. Physical source rates stay unchanged.
    let centre = -s.pocket;
    let dx = if s.secondary_peak().is_some() { 0.40 } else { 0.32 };
    let x0 = floor((s.travel + centre) / dx) - 112.;
    let mut count = 0;
    for i in 0..225 {
        // Stratify by fixed bank station and birth interval. Jitter sampling
        // inside a cell, never the velocity of a parcel already in flight.
        // A moving camera and its advancing mesh can't drag old spray along.
        let station = x0 + i as f64;
        let u = (station + 0.5 * (fract(station * 0.618033989) - 0.5)) * dx;
        let x = u - s.travel;
        let origin = s.trough(x);
        let border = smooth(i.min(224 - i) as f64 / 9.);
        let seed = s.t / 0.046 + fract(station * 0.414213562);
        let latest = floor(seed);
        for j in 0..44 {
            let age = (j as f64 + (seed - latest)) * 0.046;
            let hit = source(u, age);
            if hit.rate < 0.004 {
                continue;
            }
            for inward in [false, true] {
                let (mut v, mut w, fraction) = fan(hit, inward);
                // Match the three equal-volume reflected launches in
                // plunge.step. Sample one branch per packet and cycle
                // through all three over consecutive release intervals.
                if inward && hit.back > 0.10 {
                    let cycle = (latest as i32 - j + floor(station * 1.618) as i32).rem_euclid(3);
                    let factor = [0.86, 1., 1.14][cycle as usize];
                    v *= factor;
                    w *= factor;
                }
                let q = hit.rate * fraction;
                if age > 2. * v / 9.81 + 0.36 {
                    continue;
                }
                let z = origin + hit.z + age * w;
                let y = hit.y + age * (v - 4.905 * age);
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
                    (fade * q / (q + 0.28) * (dx / 0.32)).min(1.),
                    clear + 0.055,
                    (v - 9.81 * age).abs() / hit.vn,
                );
                count += 1;
            }
        }
    }
    for i in 0..contacts {
        let ([x, _, _, speed, wet], foot) = crate::sea::contact(i);
        // Only the wet seam follows the live contact. There is no
        // ballistic age here. All airborne water above uses history.
        let intensity = wet * (speed / 18.).min(1.) * smooth((119. * dx - (x-centre).abs()) / 6.);
        // Three quadrature points with constant total optical weight.
        // A negative final component marks an anchor and its share.
        // 225 * 44 * 2 + 321 * 3 <= CAP and the JS staging buffers.
        for [y,z] in foot {
            pos(count, x, y, z);
            fx(count, 0., intensity, 0.14, -1./3.);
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
        let next = if crate::wake::rear(next_index) == rear {
            INPUT[next_index]
        } else {
            INPUT[j]
        };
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
        let r = s.spray_chart(x, rear).0;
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
use crate::shape::{swell_front, swell_height, swell_roll, Wave};
static mut ADVANCE: f64 = 0.;
#[no_mangle]
pub unsafe extern "C" fn spray_origin(speed: f64) {
    ADVANCE = speed;
}

// A droplet samples one birth station for its entire flight. Only cache
// that wave column, never the rider-relative coordinates, eddies or cover.
// Explicit zero tag keeps the empty table in zero-filled Wasm memory.
#[derive(Clone, Copy)]
#[repr(u8)]
enum Slot {
    Empty,
    Full { site: i32, head: f64, advance: f64, dev: f64, column: Column },
}
static mut BIRTHS: [Slot; 4400 + 1800] = [Slot::Empty; 4400 + 1800];

pub(crate) unsafe fn reset_births(site: i32) {
    for slot in (&mut *core::ptr::addr_of_mut!(BIRTHS)).iter_mut() {
        if matches!(slot, Slot::Full { site: cached, .. } if *cached == site) {
            *slot = Slot::Empty;
        }
    }
}

#[inline]
unsafe fn birth(i: usize, mut wave: Wave, x: f64, age: f64) -> (f64, f64, Column, bool) {
    wave.t -= age;
    if wave.preview {
        // The title pose holds its own fixed wave.
        wave.pocket += 1.5 * age;
        return (wave.t, wave.dev, wave.section(x, false).0, false);
    }
    let time = wave.t - 1.;
    let speed = ADVANCE;
    if let Slot::Full { site, head, advance, dev, column } = &BIRTHS[i] {
        // Site defines an immutable profile. Match launch time and absolute
        // station to roundoff, including after scrubs and origin changes.
        if *site == wave.site && *head == wave.head && *advance == speed
            && (column.release_clock - time).abs() < 1e-10
            && (column.u - (wave.travel + x)).abs() < 1e-10
        {
            return (wave.t, *dev, Column { x, ..*column }, true);
        }
    }
    wave.pocket = 10. + wave.travel - swell_front(wave.site, time);
    wave.height = swell_height(wave.site, time, wave.head * 2., speed);
    wave.dev = swell_roll(wave.site, time);
    let column = wave.section(x, false).0;
    BIRTHS[i] = Slot::Full {
        site: wave.site, head: wave.head, advance: speed, dev: wave.dev, column,
    };
    (wave.t, wave.dev, column, false)
}
// The rim uses the undisturbed profile at the birth, without the
// curtain's live tracer or pressure data. Keep those derived launch inputs
// beside the existing birth horizon and leave age, wind and cover live.
#[derive(Clone, Copy)]
enum RimSample {
    Crown { y: f64, z: f64, gust: f64, rise: f64 },
    Edge { y: f64, z: f64, vy: f64, vz: f64 },
}
#[derive(Clone, Copy)]
struct RimLaunch {
    sample: RimSample,
    seed: f64,
    spill: bool,
}
static mut RIM_LAUNCH: [RimLaunch; 4400] = [RimLaunch {
    sample: RimSample::Crown { y: 0., z: 0., gust: 0., rise: 0. },
    seed: 0., spill: false,
}; 4400];

#[inline]
unsafe fn rim_launch(
    i: usize, r: &Column, born: f64, developed: f64, seed: f64, spill: bool,
    crown: bool, cacheable: bool, same_birth: bool,
) -> RimSample {
    let prev = &mut RIM_LAUNCH[i];
    // Only the launch-angle seed enters this sample. The other per-drop
    // seeds affect the live trajectory or are already in the birth key.
    if same_birth && prev.seed == seed && prev.spill == spill {
        return prev.sample;
    }
    let sample = if crown {
        let (y, z) = r.bare(PI, born, developed);
        let gust = sat(0.48
            + 0.29 * sin(1.31 * r.u - born * 2.4)
            + 0.17 * sin(3.87 * r.u + 2.11 * born)
            + 0.23 * r.breaking);
        let rise = if spill { 0.94 * r.breaking } else { r.crown(born) };
        RimSample::Crown { y, z, gust, rise }
    } else {
        let angle = r.edge - 0.075 * seed;
        let (y, z) = r.bare(angle, born, developed);
        let curl = angle - PI;
        let (vy, vz) = if curl > 0. && !spill {
            let jet = r.parcel(curl);
            (jet.vy, jet.speed)
        } else { (0., 0.) };
        RimSample::Edge { y, z, vy, vz }
    };
    if cacheable {
        *prev = RimLaunch { sample, seed, spill };
    }
    sample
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
        let (born, developed, r, same_birth) = birth(i, s, x, age);
        let k = r.breaking;
        let fringe = if spill {
            sat((60. - x.abs()) * 0.083)
        } else {
            sat((26. - r.d.abs()) * 0.24)
        };
        let (mut opacity, mut size, mut px, mut y, mut z);
        let crown = i % 3 == 0 || (!spill && mist);
        match rim_launch(i, &r, born, developed, f, spill, crown, !s.preview, same_birth) {
            RimSample::Crown { y: py, z: pz, gust, rise } => {
                let drift = age * (1.4 + 4.1 * gust) * (1. + wind * 0.75);
                // Start the wind plume at the upper boundary of the
                // aerated crown, including the raised reef slab.
                y = py
                    + (0.12 + rise + age * (1.45 + 2.9 * f + (1.3 + 2.1 * k + 3.4 * wind) * gust)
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
                    * fringe;
            }
            RimSample::Edge { y: py, z: pz, vy, vz } => {
                let sheet = sat((r.edge - 3.22) * 1.2);
                let rate = if mist { 2.2 } else { 0.64 };
                let flight = (1. - exp(-rate * age)) / rate;
                // A released packet already has vertical and shoreward
                // momentum. Only the small bursting velocity is prescribed.
                let lift = vy + (0.45 + 5.4 * c * f) * (1. - 0.65 * sheet);
                let v = if mist { 2.4 } else { 0.7 };
                y = py + (0.22 * (c - 0.5) + (lift + 9.81 / rate) * flight - age * 9.81 / rate);
                px = x + (age * v + (3. * (g - 0.5) - v) * flight);
                z = pz + ((vz + 0.4 + 2.9 * e) * flight + 0.31 * b - 0.14);
                let curl = r.edge - 0.075 * f - PI;
                if FEEDBACK.count > 0 && !s.preview && !spill && curl > 0. {
                    let release = r.release_clock - curl * jet_time(r.h);
                    let [dx, dy, dz] = feedback_velocity(r.u, release, r.release_clock);
                    px += flight * dx;
                    y += flight * dy;
                    z += flight * dz;
                }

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
    if addr == 0 {
        return (0., 0.);
    }
    let data = core::slice::from_raw_parts(addr as *const f32, crate::water::FOAM_LEN);
    let [u, v] = crate::water::sample_foam(data, offset, r.d, r.edge, [0, 1]);
    (u, v)
}
// Cache only terms fixed at detachment. Live pressure and tracer motion,
// eddies, water clearance and the optional jet reaction remain per frame.
#[derive(Clone, Copy)]
struct CurtainJet {
    root_offset: f64,
    extra_vy: f64,
    vy: f64,
    vz: f64,
    stretch: f64,
    speed: f64,
    depth: f64,
    breakup: f64,
    thinning: f64,
}
#[derive(Clone, Copy)]
struct CurtainLaunch {
    b: f64,
    g: f64,
    spill: bool,
    angle: f64,
    upper: Option<UpperPoint>,
    cluster: f64,
    fall: f64,
    jet: Option<CurtainJet>,
}
static mut CURTAIN_LAUNCH: [Option<CurtainLaunch>; 1800] = [None; 1800];

#[inline]
unsafe fn curtain_launch(
    i: usize, r: &Column, born: f64, developed: f64, b: f64, g: f64, spill: bool,
    cacheable: bool, same_birth: bool,
) -> CurtainLaunch {
    if same_birth {
        if let Some(last) = CURTAIN_LAUNCH[i] {
            if last.b == b && last.g == g && last.spill == spill {
                return last;
            }
        }
    }
    let surf = !spill && r.edge > PI;
    let angle = if surf {
        PI + (r.edge - PI).min(1.82) * (1. - b * b * b * g)
    } else {
        r.edge - 0.015 * b
    };
    let upper = r.upper_profile(angle, born, developed);
    let fall = sat((r.edge - 3.14) / 1.5);
    let cluster = 0.5 + 0.3 * sin(4. * r.u + 3. * born) + 0.2 * sin(r.u * 12. - 7. * born);
    let jet = if surf {
        let packet = r.parcel(angle - PI);
        let speed = hypot(packet.vy, packet.stretch).max(0.1);
        let (depth, air) = r.emission(packet, angle - PI);
        // Stretched, aerated edges shed more mist. This is an optical
        // weight for tracer particles, not a second mass source.
        let breakup = 0.45 + 0.85 * sqrt(air * packet.thinning());
        Some(CurtainJet { root_offset:r.root_offset(angle-PI,packet,-depth*packet.vy/speed),
            extra_vy:r.root_shear(angle-PI,packet.stretch)*packet.stretch, vy: packet.vy, vz: packet.speed, stretch: packet.stretch, speed, depth, breakup, thinning: packet.thinning() })
    } else {
        None
    };
    let result = CurtainLaunch { b, g, spill, angle, upper, cluster, fall, jet };
    if cacheable {
        CURTAIN_LAUNCH[i] = Some(result);
    }
    result
}

#[no_mangle]
pub unsafe extern "C" fn spray_curtain(spill: bool, addr: usize, offset: f64) {
    let s = render_frame();
    let t = s.t;
    for i in 0..1800 {
        let [a, b, c, d, e, f, g] = SEED[i];
        let center = if spill { -3. } else { -s.pocket };
        let x = fract(d - (s.travel + center) / 42.) * 42. - 21. + center;
        let age = 0.38 * fract(t / 0.38 + a);
        let (born, developed, r, same_birth) = birth(4400 + i, s, x, age);
        let CurtainLaunch { angle, upper, cluster, fall, jet, .. } =
            curtain_launch(i, &r, born, developed, b, g, spill, !s.preview, same_birth);
        let (py, pz) = if let Some(point) = upper {
            r.trace_upper_profile(angle, point)
        } else {
            r.profile(angle, born, developed)
        };
        let surf = jet.is_some();
        let (u, v) = eddy(addr, offset, &r);
        let mut x1 = x + age * (2.3 * (b - 0.5) + u);
        // Spray from the ventilated side of the turning sheet.
        // Advect along its flight tangent with a smaller normal velocity
        // for bursting bubbles. Previously the entire source was inside
        // the mesh, falling vertically from the inner branch.
        let (mut y, mut z) = if let Some(CurtainJet { root_offset, extra_vy, vy, vz, stretch, speed, depth, .. }) = jet {
            let eject = depth + age * (0.5 + 3.4 * f * cluster);
            (
                py + root_offset + eject * stretch / speed
                    + age * (vy + extra_vy + v + 1.45 * (c - 0.29) - 4.905 * age),
                pz - eject * vy / speed + age * (vz + 1.5 * e),
            )
        } else {
            let y = py
                + (0.075 + (c - 0.5) * 0.32 + age * (0.25 - 3.3 * fall * cluster + v)
                    - 4.905 * age * age);
            let z = pz + ((e - 0.6) * (0.55 + age * 1.3) + age * 2.1);
            (y, z)
        };
        if FEEDBACK.count > 0 && !s.preview && surf {
            let release = r.release_clock - (angle - PI) * jet_time(r.h);
            let [dx, dy, dz] = feedback_velocity(r.u, release, r.release_clock);
            x1 += age * dx;
            y += age * dy;
            z += age * dz;
        }
        // A stretched piece of the ventilated rim separating into
        // smaller drops. Its endpoints follow the same ballistic path as
        // the head, sampled over a short emission interval, including
        // eddy and rider-induced slip. No new mass, contact, or RNG.
        let mut tail = [0.;3];
        if let Some(j) = jet {
            if i >= 1000 && age > 0. {
                let stretch = sqrt(j.thinning);
                let dt = age.min(0.024 + 0.058 * f) * stretch
                    * (1. - smooth((age - 0.073) / (0.082 + 0.16 * g)));
                let h0 = py + j.root_offset + j.depth * j.stretch / j.speed;
                let z0 = pz - j.depth * j.vy / j.speed;
                tail = [
                    dt * (x1 - x) / age,
                    dt * ((y - h0) / age - 4.905 * (age - dt)),
                    dt * (z - z0) / age,
                ];
            }
        }
        plane(i,tail[0],tail[1],tail[2]);
        let mut fade = sat((21. - (x - center).abs()) * 0.32) * sat(1. - age / 0.38);
        if let Some(jet) = jet {
            fade *= jet.breakup * smooth(r.breaking * 1.6);
        }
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
                * fade
                * (0.42 + 0.74 * cluster)
                * if surf && i < 1000 { 0.21 } else { 1. },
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
        let (r, time) = launch.spray_chart(x, false);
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
            let dz = hit.z + k + 0.42 * age * w;
            z = s.trough(ox) + dz;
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
            let dz = hit.z + forward * flight - (0.6 + wind) * (age - flight);
            z = s.trough(ox) + dz;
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
        let pz = s.trough(px) + hit.z + flight * out - 1.63 * wind * (age - flight);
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
