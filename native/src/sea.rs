// The breaking-water chart is sampled once per display frame. JS supplies
// one wave state and pointers to the dynamic grids for the entire mesh. From here down to
// the WebGL attributes, no JS objects or callbacks are needed per vertex.
use crate::math::{mix, sat, smooth};
use crate::{cos, exp, pow, sin, sqrt};
use core::{
    f64::consts::PI,
    ptr::{addr_of, addr_of_mut},
    slice,
};

// Distance from the low point back to the level of the lagoon.
// Trough-relative coordinates. A fitted length, not surveyed bathymetry.
pub const REEF_RUN: f64 = 42.;
#[no_mangle]
pub extern "C" fn reef_run() -> f64 {
    REEF_RUN
}

// Split the seaward shoulder into a short crown and a much broader
// incoming swell. The old single Gaussian made the crest an isolated
// mound. Both terms have zero slope at the join. At full drawdown
// the broad term has a gently rolled, nearly level upper shelf.
fn bench(d: f64, u: f64, h: f64, cap: f64, datum: f64) -> (f64, f64) {
    // Carry the unbroken set *behind* the peel. Using only the local
    // crest height here extrudes the spent section's cliff out to sea.
    let width = 64.;
    let q = d / width;
    let draw = (datum / 3.).clamp(0., 1.);
    let flat = 0.78 * draw;
    let shoal = 1. - smooth(((u - 37.).abs() - 50.) / 92.);
    let broad = 1.58 * datum * shoal;
    let height = broad * exp(-q * q * (1. - flat + flat * q * q));
    // Match the incoming swell profile as drawdown first develops
    // and again as the water levels equalize. Use these same length
    // scales in the derivative for the normal and spray.
    let initial = 19. * sqrt((h + 2.) / 8.);
    let bend_width = initial + (17. - initial) * draw;
    let lip_width = initial + (9. - initial) * draw;
    let b = 1. / (bend_width * bend_width);
    let l = 1. / (lip_width * lip_width);
    let bend = (2. * h - datum - broad) * exp(-d * d * b);
    let lip = cap * exp(-d * d * l);
    let slope =
        height * (2. * q / width) * (1. - flat + 2. * flat * q * q) + 2. * d * (bend * b + lip * l);
    (datum + height + bend + lip, slope)
}
#[no_mangle]
pub extern "C" fn reef_bench(d: f64, u: f64, h: f64, cap: f64, datum: f64) -> f64 {
    bench(d, u, h, cap, datum).0
}
const WIDTH: usize = 321;
const TROUGH: usize = 39;
const BASE: usize = TROUGH + 24;
const LAST: usize = 122;
const ROUND: usize = 6;
const SHELL: usize = 20;
const BACK: usize = 35;
// Metres in front of the incoming trough. Nine common samples span
// the board and the wake where the active set member changes.
const JOIN_FRONT: usize = 22;
const JOIN_REAR: usize = 17;
const JOIN_STEPS: usize = 8;
const JOIN_START: f64 = 12.5;
const JOIN_END: f64 = 7.5;
#[inline]
fn join_z(n: usize) -> f64 {
    mix(JOIN_START, JOIN_END, n as f64/JOIN_STEPS as f64)
}
// [amplitude, alongshore phase, chart-angle phase, time phase]
const CHOP: [[f64; 4]; 4] = [
    [0.049, 0.84, 1.31, -3.91],
    [0.027, -1.95, 0.85, -4.57],
    [0.014, 2.94, -1.65, -5.75],
    [0.035, -0.57, -0.56, -2.8],
];
const REAR_CHOP: [[f64; 4]; 3] = [
    [0.073, 0.7, -1.2, 2.13],
    [0.055, 2.4, 1.94, 3.73],
    [0.032, 3.2, -0.72, -2.6],
];
type RearChopPhase = [[f64; 2]; 3];
type ChopPhase = [[f64; 2]; 4];

#[inline]
fn sine_cosine(a: f64) -> [f64; 2] { [sin(a), cos(a)] }

#[inline]
fn chop(a: f64, t: f64, u: f64) -> f64 {
    let b = 7. * a - 1.6 * t;
    let terms = CHOP.map(|[amplitude, along, chart, time]|
        amplitude * sin(along * u + chart * b + time * t));
    terms[0] + terms[1] + terms[2] + terms[3]
}

#[inline]
fn shared_chop(along: ChopPhase, row: ChopPhase) -> f64 {
    let term = |i: usize| CHOP[i][0]
        * (along[i][0] * row[i][1] + along[i][1] * row[i][0]);
    term(0) + term(1) + term(2) + term(3)
}

// Do not use the regrouped phase near a published f32 rounding boundary.
// The scale includes the coordinate, clock and phase arithmetic. This is
// a conservative roundoff guard for the supported coordinate ranges;
// JavaScript transcendental accuracy is implementation-dependent.
#[inline]
fn same_rounding(value: f64, radius: f64) -> bool {
    ((value - radius) as f32).to_bits() == ((value + radius) as f32).to_bits()
}

const EXTRA: usize = ROUND + SHELL + BACK;
#[no_mangle]
pub extern "C" fn sea_width() -> usize {
    WIDTH
}
#[no_mangle]
pub extern "C" fn sea_bed_rows() -> usize {
    BASE + 1
}

// The jetty reflection travels against the peel. In its narrow overlap
// a single regular column can span the entire drop. Add the variation
// of the falling edge to the sampling measure, then normalize again.
// The number of triangles, simulation grid and section law stay fixed.
const PROBES: usize = 448;
const STEP: f64 = 1. / 16.;
struct Reflected {
    start: f64,
    extra: [f64; PROBES + 1],
}
impl Reflected {
    fn new(x: f64) -> Self {
        // Cover the reflected return's leading and trailing flanks
        // (9.4 and 17.5 m in the section model).
        let start = x - 10.;
        let mut extra = [0.; PROBES + 1];
        let mut last = 0.;
        for i in 0..=PROBES {
            let r = crate::shape::section(start + STEP * i as f64, false).0;
            // Ignore the part of a free jet below the nominal trough.
            let age = (r.edge - PI).min(sqrt(2. / 0.58));
            if i > 0 {
                let da = (age - last).abs();
                let fall = 0.58 * r.h * da * (age + last);
                let run = if da > 0. { da * r.jet_slope() } else { 0. };
                // Render budget: roughly one extra column per metre of
                // edge motion in excess of the horizontal spacing.
                let excess = (length(fall, run) - STEP).max(0.);
                extra[i] = extra[i - 1] + excess * 2. / (WIDTH - 1) as f64;
            }
            last = age;
        }
        Self { start, extra }
    }
    fn cumulative(&self, x: f64) -> f64 {
        let v = ((x - self.start) / STEP).clamp(0., PROBES as f64);
        let i = (v as usize).min(PROBES - 1);
        mix(self.extra[i], self.extra[i + 1], v - i as f64)
    }
}

// Invert a smooth density distribution rather than centring the entire
// resolution budget on the player. Both the advancing lip and the rider
// have sub-metre spacing even after a long run in opposite directions.
// The tail covers the whitewater return. Keep the mapping monotone when
// these regions overlap. No camera or board state enters the wave solver.
struct Sampling {
    reflected: Option<Reflected>,
    focus: f64,
    spread: f64,
    loss: f64,
    start: f64,
    step: f64,
}
impl Sampling {
    fn cumulative(&self, x: f64) -> f64 {
        let curve = |u: f64, w: f64| u / sqrt(u * u + w * w);
        let d = x - self.focus;
        0.066 * x / 390.
            + 0.138 * curve(x, 80.)
            + 0.254 * curve(x, 12.)
            + 0.425 * curve(d, self.spread)
            + 0.117 * curve(d + self.loss, 24. + self.spread)
            + self.reflected.as_ref().map_or(0., |r| r.cumulative(x))
    }
    fn new(spill: bool) -> Self {
        let w = crate::shape::render_frame();
        let mut sampler = Sampling {
            reflected: w.secondary_peak().map(Reflected::new),
            focus: -w.pocket,
            spread: if spill { 44. } else { 12.5 },
            loss: if spill { 0. } else { 31. },
            start: 0.,
            step: 0.,
        };
        sampler.start = sampler.cumulative(-390.);
        sampler.step = (sampler.cumulative(390.) - sampler.start) / (WIDTH - 1) as f64;
        sampler
    }
    fn at(&self, i: usize) -> f64 {
        let target = self.start + i as f64 * self.step;
        let (mut left, mut right) = (-390., 390.);
        for _ in 0..22 {
            let m = 0.5 * (left + right);
            if self.cumulative(m) < target {
                left = m
            } else {
                right = m
            }
        }
        0.5 * (left + right)
    }
}
const LEN: usize = WIDTH * (LAST + 1 + EXTRA);

// Static, single-renderer memory. Three.js keeps direct typed views of
// these planes. Never grow memory or alias these as writable inputs.
struct Mesh {
    pos: [[f32; 3]; LEN],
    normal: [[f32; 3]; LEN],
    field: [[f32; 4]; LEN],
    cap: [[f32; 2]; LEN],
    hit: [[f32; 3]; LEN],
    jet: [[f32; 2]; LEN],
    // Launch speed and fractional thinning. Only free-flight vertices
    // have a release label. The rest use the carrier velocity.
    liquid: [[f32; 2]; LEN],
    // Per-column offsets, jet speed relative to the crest and face height.
    // The material can reconstruct shore coordinates without resampling shape.
    skin: [[f32; 4]; WIDTH * 3],
    // Source coordinates for the low-frequency shoulder normal only.
    // Retain every original short ripple in the positions and contact data.
    shoulder_yz: [[f32; 2]; BACK * WIDTH],
    flat_y: [f32; TROUGH * WIDTH],
    contacts: [[f64; 5]; WIDTH],
    // Corresponding column in the rendered surface, for locating the
    // outer edge of each wetted nose without a second inverse search.
    contact_at: [usize; WIDTH],
}
static mut OUT: Mesh = Mesh {
    pos: [[0.; 3]; LEN],
    normal: [[0.; 3]; LEN],
    field: [[0.; 4]; LEN],
    cap: [[0.; 2]; LEN],
    hit: [[0.; 3]; LEN],
    jet: [[0.; 2]; LEN],
    liquid: [[0.; 2]; LEN],
    skin: [[0.; 4]; WIDTH * 3],
    shoulder_yz: [[0.; 2]; BACK * WIDTH],
    flat_y: [0.; TROUGH * WIDTH],
    contacts: [[0.; 5]; WIDTH],
    contact_at: [0; WIDTH],
};

macro_rules! address {
    ($name:ident, $field:ident) => {
        #[no_mangle]
        pub extern "C" fn $name() -> usize {
            unsafe { addr_of_mut!(OUT.$field) as usize }
        }
    };
}
address!(sea_xyz, pos);
address!(sea_normals, normal);
address!(sea_field, field);
address!(sea_cap, cap);
address!(sea_hit, hit);
address!(sea_jet, jet);
address!(sea_liquid, liquid);
address!(sea_skin, skin);
address!(sea_contacts, contacts);

#[inline(always)]
fn positive(x: f64) -> f64 {
    if x < 0. {
        0.
    } else {
        x
    }
}
#[inline(always)]
fn length(x: f64, y: f64) -> f64 {
    sqrt(x * x + y * y)
}

// Foam texture and two consecutive pressure grids are owned by the field
// solver. Read their displacement and entrained-air channels without copies.
use crate::water::{bilinear, layer_row, layer_weight, sample_foam, FOAM_LEN, LAYER_DX, NZ};
// Last material label removed from the attached strip, one field for
// each time slice. The maximum width is that of the existing Wedge grid.
const LIMIT: usize = 112;
static mut RETIRED: [[f64; LIMIT]; 2] = [[f64::NEG_INFINITY; LIMIT]; 2];
#[no_mangle]
pub extern "C" fn released_ptr() -> *mut f64 {
    addr_of_mut!(RETIRED).cast()
}

// A re-expanding prescribed fold must not recover labels now in free
// flight. Blend the lost length, not absolute dates. -infinity denotes
// an unbroken/no-history neighbour, with zero missing length.
#[no_mangle]
pub extern "C" fn attached_tip(
    edge: f64, time: f64, h: f64, a0: f64, a1: f64, b0: f64, b1: f64,
    along: f64, phase: f64,
) -> f64 {
    if edge <= PI { return edge; }
    let scale = jet_time(h);
    let gap = |last: f64| (edge - PI - (time - last).max(0.) / scale).max(0.);
    let removed = mix(mix(gap(a0), gap(a1), along), mix(gap(b0), gap(b1), along), phase);
    (edge - removed).max(PI)
}

#[derive(Copy, Clone)]
struct Grids {
    detached: bool,
    foam: usize,
    offset: f64,
    a: usize,
    b: usize,
    left_a: f64,
    left_b: f64,
    nx: usize,
    f: f64,
}
static mut CURRENT: Grids = Grids {
    detached: false,
    foam: 0,
    offset: 0.,
    a: 0,
    b: 0,
    left_a: 0.,
    left_b: 0.,
    nx: 0,
    f: 0.,
};
struct Water<'a> {
    limits: Option<&'a [[f64; LIMIT]; 2]>,
    foam: &'a [f32],
    offset: f64,
    a: &'a [f32],
    b: &'a [f32],
    left_a: f64,
    left_b: f64,
    nx: usize,
    f: f64,
}
impl Grids {
    // SAFETY: the JS adapter provides live, aligned addresses inside the
    // same fixed Wasm memory. A spilling break has no pressure grids.
    unsafe fn view(&self) -> Water<'_> {
        Water {
            limits: if self.detached && self.nx != 0 {
                Some(&*addr_of!(RETIRED))
            } else {None},
            foam: if self.foam == 0 {
                &[]
            } else {
                slice::from_raw_parts(self.foam as *const f32, FOAM_LEN)
            },
            a: if self.nx == 0 {
                &[]
            } else {
                slice::from_raw_parts(self.a as *const f32, self.nx * NZ * 4)
            },
            b: if self.nx == 0 {
                &[]
            } else {
                slice::from_raw_parts(self.b as *const f32, self.nx * NZ * 4)
            },
            offset: self.offset,
            left_a: self.left_a,
            left_b: self.left_b,
            nx: self.nx,
            f: self.f,
        }
    }
}
impl Water<'_> {
    #[inline]
    fn tracer(&self, d: f64, a: f64) -> f64 {
        sample_foam(self.foam, self.offset, d, a, [3])[0]
    }

    // Interpolate in Z, X and then time. The mesh only needs height and
    // entrained energy, while spray also needs both velocity components.
    #[inline]
    fn layer<const C: usize>(&self, u: f64, z: f64, channels: [usize; C]) -> [f64; C] {
        let v = layer_row(z);
        if self.nx == 0 || v <= 0. || v >= (NZ - 1) as f64 {
            return [0.; C];
        }
        let j = v as usize;
        let read = |data: &[f32], left: f64| {
            let x = u / LAYER_DX - left;
            if x < 0. || x >= (self.nx - 1) as f64 {
                return [0.; C];
            }
            let i = x as usize;
            let k = 4 * (i * NZ + j);
            channels.map(|c| bilinear(data, k + c, 4 * NZ, v - j as f64, x - i as f64))
        };
        let a = read(self.a, self.left_a);
        let b = read(self.b, self.left_b);
        core::array::from_fn(|i| mix(a[i], b[i], self.f))
    }

    #[inline]
    fn skin(&self, u: f64, z: f64, a: f64) -> (f64, f64) {
        let [h, e] = self.layer(u, z, [0, 3]);
        let weight = layer_weight(a);
        (weight * h, weight * aeration(e))
    }
}

#[inline]
fn aeration(energy: f64) -> f64 {
    1. - exp(-energy * 0.57)
}

#[derive(Clone, Copy, Default)]
pub struct Column {
    pub x: f64,
    pub u: f64,
    pub d: f64,
    pub h: f64,
    pub rz: f64,
    pub shape: f64,
    pub width: f64,
    pub arc: f64,
    pub bowl: f64,
    pub shelf: f64,
    pub shift: f64,
    pub datum: f64,
    pub jet: f64,
    pub supply: f64,
    pub release_clock: f64,
    pub wedge: bool,
    pub edge: f64,
    pub broken: f64,
    pub breaking: f64,
    pub slab: f64,
    pub spill: bool,
    pub crown_tangent: f64,
}
#[derive(Clone, Copy)]
struct Point {
    y: f64,
    z: f64,
    height: f64,
    air: f64,
    // The contact, arc length and material attributes all use this
    // same release. Only the free, plunging sheet carries a parcel.
    emitted: Option<Parcel>,
    throw: f64,
}
// Seconds of free fall per radian of curl in the local crest frame.
#[inline]
pub(crate) fn jet_time(height: f64) -> f64 {
    sqrt(1.16 * height / 9.81)
}

#[derive(Clone, Copy)]
pub(crate) struct Parcel {
    pub speed: f64,   // shoreward velocity relative to the translating crown
    pub stretch: f64, // dz/d(age) along the sheet
    pub vy: f64,
    pub flux: f64, // m³/(s m) at the emitter before coherent-area weighting
}

impl Parcel {
    // At fixed emitted flux the ratio of thickness now to thickness
    // at release is launch speed / current material spacing speed.
    // Use stretching for optical breakup only. Never delete fluid here.
    pub fn thinning(&self) -> f64 {
        sat(1. - self.speed / length(self.stretch, self.vy).max(1e-6))
    }
}

// Retard the existing throw fluctuations, cross wave and slab modulation
// to emission time. All are still fitted envelopes, not observed loads.
// The material discharge uses a stationary head at each bank, so collapse
// cannot instantaneously accelerate water already in free flight.
fn packet(u: f64, t: f64, h: f64, rz: f64, jet: f64, wedge: bool, slab: f64, age: f64) -> Parcel {
    let launch = t - age;
    let a = 0.54 * u - 0.75 * launch;
    let b = 1.14 * u + 0.58 * launch;
    let mut ratio = jet + 0.056 * sin(a) + 0.026 * sin(b);
    let mut grad = 0.056 * 0.75 * cos(a) - 0.026 * 0.58 * cos(b);
    let mut cross = 0.;
    if wedge {
        let seam = crate::shape::reflected_seam(u, launch);
        let g = exp(-seam * seam / (17.5 * 17.5));
        let part = 0.7 + 0.3 * cos(0.145 * seam);
        let r = ((launch - 1.8) / 3.).clamp(0., 1.);
        cross = g * part * smooth(r);
        let dc =
            crate::shape::RETURN_SPEED * g * smooth(r) * (-2. * seam * part / (17.5 * 17.5) - 0.0435 * sin(0.145 * seam))
                - g * part * 2. * r * (1. - r);
        ratio += 0.79 * 0.12 * cross;
        grad += 0.79 * 0.12 * dc;
    }
    let scale = 0.60 * rz / jet_time(h);
    // The fitted strength ranges are disjoint (0, 1.05–1.91, ≥2.49).
    let lip = crate::shape::slab_at(u, launch + 1., slab > 2., slab > 0.);
    let flux = (0.165 + 0.055 * lip + 0.085 * cross) * sqrt(h / 5.) * sqrt(4. * 9.81 * h);
    Parcel {
        speed: scale * ratio,
        stretch: scale * (ratio + grad * age),
        vy: -9.81 * age,
        flux,
    }
}

// Make scalar probes and the mesh call exactly the same emitter.
static mut PACKET: [f64; 4] = [0.; 4];
#[no_mangle]
pub unsafe extern "C" fn jet_packet(
    u: f64,
    t: f64,
    h: f64,
    rz: f64,
    jet: f64,
    wedge: bool,
    slab: f64,
    age: f64,
) -> *const f64 {
    let p = packet(u, t, h, rz, jet, wedge, slab, age);
    PACKET = [p.speed, p.stretch, p.vy, p.flux];
    addr_of!(PACKET).cast()
}

impl Column {
    // A continuous strip of water, parametrised by seconds since release.
    // The crest travels in a fitted accelerating chart. Relative to that
    // carrier, a packet keeps its horizontal momentum. Its spacing from
    // the next packet depends on the launch gradient as well as its speed.
    pub(crate) fn parcel(&self, curl: f64) -> Parcel {
        packet(
            self.u,
            self.release_clock,
            self.supply,
            self.rz,
            self.jet,
            self.wedge,
            self.slab,
            curl * jet_time(self.h),
        )
    }
    #[inline]
    pub(crate) fn jet_slope(&self) -> f64 {
        jet_time(self.h) * self.parcel(0.).speed
    }
    #[inline]
    pub(crate) fn jet_run(&self, c: f64) -> f64 {
        c * jet_time(self.h) * self.parcel(c).speed
    }
    pub(crate) fn jet_inverse(&self, run: f64) -> f64 {
        let mut c = run / self.jet_slope();
        let tau = jet_time(self.h);
        // Probes beyond the longest supplied sheet (2.04 + 0.18)
        // must not follow oscillatory release data arbitrarily far back.
        if c > 1.8 {
            let end = self.parcel(2.22);
            if run > 2.22 * tau * end.speed {
                return 2.22 + (run / tau - 2.22 * end.speed) / end.stretch.max(0.5);
            }
            c = c.min(2.22);
        }
        for _ in 0..4 {
            let p = self.parcel(c);
            c -= (c * p.speed - run / tau) / p.stretch.max(0.5);
        }
        c
    }
    pub(crate) fn wet_depth(&self, p: Parcel) -> f64 {
        self.breaking * p.flux / length(p.vy, p.stretch).max(1.)
    }
    #[inline]
    pub(crate) fn crown(&self, t: f64) -> f64 {
        let mass = smooth((self.shape - 0.45) / 0.34).max(smooth((self.edge - PI) / 0.4));
        let scale = sqrt(self.h / 6.).clamp(0.82, 1.86);
        let swell = 0.71 * sin(0.66 * self.u - 1.82 * t) + 0.29 * sin(1.22 * self.u + 1.39 * t);
        mass * scale * (0.32 + (0.62 + 0.54 * self.slab) * self.breaking) * (1. + 0.096 * swell)
    }
    // Pair the two faces of a finite sheet. Air increases its visible
    // thickness but contributes no water to the discharge. The small
    // corrugations label emitted water, including at the turning rim.
    fn skin(&self, tip: Parcel) -> Skin {
        let mass = smooth((self.shape - 0.45) / 0.34).max(smooth((self.edge - PI) / 0.4));
        let scale = sqrt(self.h / 6.).clamp(0.82, 1.86);
        let u = self.u;
        let launch = self.release_clock - (self.edge - PI) * jet_time(self.h);
        let finger = 0.5 + 0.29 * sin(2.02 * u + 2.24 * launch)
            + 0.21 * sin(4.5 * u - 3.16 * launch);
        Skin {
            mass, scale, crown: self.crown(self.release_clock + 1.),
            nose: mass * (0.064 * scale + (0.75 + 0.55 * finger) * self.wet_depth(tip)),
        }
    }
    fn thickness(&self, skin: &Skin, parcel: Parcel, c: f64, v: f64) -> f64 {
        let launch = self.release_clock - jet_time(self.h) * c;
        let u = self.u;
        let ridge = 0.071 * sin(2.31 * u - 3.21 * launch)
            + 0.043 * sin(4.07 * u + 4.23 * launch)
            + 0.088 * sin(1.07 * u + 2.13 * launch);
        let root = 1. - smooth(c / 1.87);
        let water = skin.mass * (0.093 * skin.scale + 1.61 * self.wet_depth(parcel));
        let envelope = mix(water, skin.crown, root) * (1. + ridge * smooth(c / 0.56));
        mix(2. * skin.nose, envelope, smooth(v / 0.32))
    }
    // Spray leaves the air-facing side, including the changing radius
    // of the rim. Keep an optical depth and a separate water fraction.
    pub(crate) fn emission(&self, p: Parcel, curl: f64) -> (f64, f64) {
        let b = self.edge - PI;
        let skin = self.skin(self.parcel(b));
        let depth = self.thickness(&skin, p, curl, 1. - curl / b.max(1e-8));
        let air = sat(1. - self.wet_depth(p) / depth.max(1e-8));
        (depth, air)
    }
    // The rearHeight/rearChop profile shared by the back mesh and
    // board spray. Return the height and the long-wave slope dy/dz.
    #[inline]
    pub(crate) fn shoulder(&self, z: f64, age: f64) -> (f64, f64) {
        let (y, slope, _) = self.shoulder_detail(z, age);
        (y, slope)
    }
    #[inline]
    fn shoulder_detail(&self, z: f64, age: f64) -> (f64, f64, f64) {
        self.shoulder_cached(z, age, None)
    }

    #[inline]
    fn shoulder_cached(&self, z: f64, age: f64, cached: Option<f64>) -> (f64, f64, f64) {
        let u = self.u;
        let crest = -self.run(PI, sin(PI), -1.);
        let scale = sqrt((self.h + 2.) / 8.);
        let cap = smooth((self.shape - 0.41) / 0.31)
            * scale
            * (0.41 + (0.64 + 0.64 * self.slab) * self.breaking);
        let width = 19. * scale;
        let q = positive(crest - z) / width;
        let rise = (2. * self.h + cap - self.datum) * exp(-(q * q));
        let chop = cached.unwrap_or_else(|| {
            let terms = REAR_CHOP.map(|[amp, along, run, time]|
                amp * sin(along * u + run * z + time * age));
            terms[0] + terms[1] + terms[2]
        });
        if z > crest {
            // The exposed jet beyond the crown descends into the face.
            // As in rearHeight, its aerated shell thins with flight time.
            let c = self.jet_inverse(z - crest);
            let root = 1. + 1.6 * c * c;
            let y = self.h * (2. - 0.58 * c * c) + cap / root;
            let slope = -c * (1.16 * self.h + 3.2 * cap / (root * root))
                / (self.parcel(c).stretch * jet_time(self.h));
            return (y + chop, slope, y);
        }
        if self.datum > 0. {
            let (y, slope) = bench(crest - z, u, self.h, cap, self.datum);
            return (y + chop, slope, y);
        }
        (
            self.datum + rise + chop,
            2. * q * rise / width,
            self.datum + rise,
        )
    }

    #[inline]
    pub(crate) fn run(&self, a: f64, s: f64, c: f64) -> f64 {
        self.shape * self.rz * s
            + (1. - self.shape) * self.width * a
            + s * (self.arc * c + self.bowl * s)
            - if self.shelf != 0. {
                0.59 * self.shelf * s * s * sin(3. * a)
            } else {
                0.
            }
    }
    #[inline]
    pub(crate) fn flat_base(&self) -> f64 {
        self.shape * self.rz + (1. - self.shape) * self.width + self.arc
    }
    #[inline]
    pub(crate) fn flat_run(&self, a: f64) -> f64 {
        -8. * a + (8. - self.flat_base()) * a / (1. + 4. * a * a)
    }
    // Two representations of the same stretch of water meet at 10 m
    // ahead of the next trough. Invert the front's spacing there so it
    // uses exactly the rear's samples, even with a laterally varying bank.
    #[inline]
    fn join_angle(&self, z: f64) -> f64 {
        let mut a = -z/8.;
        for _ in 0..3 {
            let q = 4.*a*a;
            let f = (8.-self.flat_base())/(1.+q);
            let rate = -8. + self.shift*0.14;
            a -= ((rate+f)*a-z)/(rate+f*(1.-q)/(1.+q));
        }
        a
    }
    #[inline]
    pub(crate) fn back_scale(&self) -> f64 {
        (1. - self.shape) * self.width + self.arc - self.rz * self.shape
    }
    #[inline]
    // Distant member of a set. The visible upper envelope suffices
    // outside the active chart. Compute the rounded front by inverting
    // its own horizontal run. A spent bore has no overhanging sheet.
    fn far_rise(&self, z: f64, t: f64) -> f64 {
        let root = -self.run(PI, 0., -1.);
        if z <= root {
            return self.shoulder_detail(z,t).2;
        }
        if z >= 0. { return 0.; }
        let (mut lo, mut hi)=(0.,PI);
        for _ in 0..10 {
            let a=0.5*(lo+hi);
            if self.run(a,sin(a),cos(a)) < -z {lo=a} else {hi=a}
        }
        self.h*(1.-cos(0.5*(lo+hi)))
    }
    fn rim(&self, t: f64) -> f64 {
        0.082 * sin(3.6 * self.u + t * 5.5)
            + 0.155 * sin(1.33 * self.u + t * 2.73)
            + 0.036 * sin(7.52 * self.u - t * 3.9)
    }

    // Shared elevation in the wet shoulder and in the finite jet strip.
    // Relative to the nominal crest, at fixed wave phase.
    #[inline]
    fn root_height(&self, a: f64) -> f64 {
        if self.crown_tangent <= 0. || a <= 2.5 || a >= PI + 0.65 { return 0.; }
        let b = a.min(PI) - 2.5;
        let bend = (a - PI).max(0.);
        (1. - smooth(bend / 0.65)) * self.crown_tangent
            * (b * b / (2. * (PI - 2.5)) + bend)
    }

    // Linear extension through each cross section of the root.
    // The local shear (y,z) -> (y + k*z,z) has unit determinant.
    // Wet depth and skin width both project by the same factor.
    #[inline]
    pub(crate) fn root_shear(&self, c: f64, stretch: f64) -> f64 {
        if c >= 0.65 || self.crown_tangent <= 0. { return 0.; }
        let u = c / 0.65;
        let d = 1. - smooth(u) - 6. * u * (1. - u) * ((PI - 2.5) / 2. + c) / 0.65;
        self.crown_tangent * d / (jet_time(self.h) * stretch)
    }

    // Move a finite distance across the shell using the curved root,
    // not a tangent extended through the entire thickness. Linear seed
    // plus one Newton step on the emitted label. dz is nonnegative.
    pub(crate) fn root_offset(&self, c: f64, parcel: Parcel, dz: f64) -> f64 {
        if c >= 0.65 || self.crown_tangent <= 0. || dz == 0. { return 0.; }
        let t = jet_time(self.h);
        let mut q = c + dz / (t * parcel.stretch);
        let next = self.parcel(q.min(0.65));
        q = q.min(0.65);
        q -= (q*next.speed - c*parcel.speed - dz/t) / next.stretch.max(0.5);
        self.root_height(PI + q.max(c)) - self.root_height(PI + c)
    }

    // shape.profile at full detail, including the chop in the mean-flow
    // frame. Keep the unshifted run for the pressure-field coordinates.
    fn point(&self, a: f64, t: f64, developed: f64, rim: f64, water: &Water) -> Point {
        self.point_on_chart(a, t, developed, rim, water, None, None)
    }

    fn point_on_chart(
        &self,
        a: f64,
        t: f64,
        developed: f64,
        rim: f64,
        water: &Water,
        angles: Option<[f64; 2]>,
        cached_chop: Option<f64>,
    ) -> Point {
        let u = self.u;
        let (mut y, mut z, run, f, c);
        let mut emitted = None;
        let mut throw = 0.;
        if a < 0. {
            run = self.flat_run(a);
            z = self.rz + run;
            let v = z + t * 4.;
            let q = sat((z - self.rz) / REEF_RUN);
            let flat = self.datum * (q * q * q * (10. + q * (6. * q - 15.)));
            y = flat
                + (0.13 * sin(z * 1.04 + 0.32 * u + t * 2.)
                    + 0.15 * sin(v * 0.73 + 0.18 * u)
                    + 0.052 * sin(2. * z - 0.65 * u + t * 3.)
                    + 0.055 * cos(u * 1.4 - z * 1.4))
                    * smooth(-a * 0.85)
                    * if self.spill { 0.62 } else { 1. };
            z += self.shift * positive(1. + a * 0.14);
            f = 0.;
            c = 1.;
        } else if a <= PI {
            [f, c] = angles.unwrap_or_else(|| [sin(a), cos(a)]);
            run = -self.run(a, f, c);
            z = self.rz + run + self.shift;
            y = self.h * (1. - c);
        } else {
            let curl = a - PI;
            run = -self.run(PI, sin(PI), -1.);
            if self.spill {
                let scale = self.back_scale();
                let q = scale / (self.width + self.arc);
                let m = q * q;
                let w = m + (1. - m) * (1. / (1. + 0.5 * curl * curl));
                z = self.rz + run - scale * curl + self.shift;
                y = 2. * self.h * exp(-0.25 * curl * curl * w);
                f = sin(PI);
                c = -1.;
            } else {
                let drop = self.parcel(curl);
                throw = curl * jet_time(self.h) * drop.speed;
                emitted = Some(drop);
                z = self.rz + run + throw + self.shift;
                y = self.h * (2. - 0.58 * curl * curl);
                f = sin(a);
                c = cos(a);
            }
        }
        // Same root fillet as the contact sheet in dynamics.js.
        // Apply to both skins and their spray sources, then let the
        // ballistic trajectory take over. Horizontal throw is untouched.
        y += self.root_height(a);
        if a > -0.96 {
            let k = smooth((a + 0.96) / 1.75);
            let r = smooth((a - 2.12) / 1.86) * developed * rim;
            let chop = cached_chop.unwrap_or_else(|| chop(a, t, u));
            z += chop * k * f;
            z += r;
            y += chop * k * c;
            y += r * 0.68;
        }
        let (height, air) = if a < 1.6 {
            water.skin(u, run, a)
        } else {
            (0., 0.)
        };
        y += height;
        let d = water.tracer(self.d, a);
        if d != 0. {
            // For a spilling back the chop stays vertical but the tracer
            // displacement still follows the unwrapped chart angle.
            if self.spill && a > PI {
                y += d * cos(a);
                z += d * sin(a)
            } else {
                y += d * c;
                z += d * f
            }
        }
        Point { y, z, height, air, emitted, throw }
    }
    // The pressure-layer displacement is zero above this chart angle.
    // Cache the immutable upper point but keep the live surface tracer.
    pub(crate) fn upper_profile(&self, a: f64, t: f64, developed: f64) -> Option<UpperPoint> {
        if a < 1.6 {
            return None;
        }
        let (y, z) = self.bare(a, t, developed);
        Some(UpperPoint { y, z, sin: sin(a), cos: cos(a) })
    }

    pub(crate) fn trace_upper_profile(&self, a: f64, p: UpperPoint) -> (f64, f64) {
        let grids = unsafe { CURRENT };
        let d = unsafe { grids.view() }.tracer(self.d, a);
        if d == 0. {
            (p.y, p.z)
        } else {
            (p.y + d * p.cos, p.z + d * p.sin)
        }
    }

    pub fn profile(&self, a: f64, t: f64, developed: f64) -> (f64, f64) {
        let grids = unsafe { CURRENT };
        let p = self.point(a, t, developed, self.rim(t), &unsafe { grids.view() });
        (p.y, p.z)
    }
}

#[derive(Clone, Copy)]
pub(crate) struct UpperPoint {
    y: f64,
    z: f64,
    sin: f64,
    cos: f64,
}

struct Skin {
    mass: f64,
    scale: f64,
    crown: f64,
    nose: f64,
}

// Synchronous probes in the local crown frame. No reads from a display
// frame, hence safe for midpoint, steering forecasts and headless replays.
// Pairs correspond to the return rows of Mesh::crest. Ignore tracer and
// capillary displacement here, as for the ride's low-pass wave carrier.
static mut STRIP: [[f64; 8]; SHELL + 1] = [[0.; 8]; SHELL + 1];
#[no_mangle]
pub extern "C" fn jet_strip_ptr() -> *const f64 {
    addr_of!(STRIP).cast()
}
// Cross-sectional capacity normal to the falling strip. At a folding
// root the geometric envelope can be thinner than the potential liquid
// discharge. Only what fits can leave the prescribed carrier as a jet.
// Share the exact thickness kernel with the mesh and the collision strip.
#[no_mangle]
pub extern "C" fn jet_capacity(
    u: f64, clock: f64, h: f64, supply: f64, rz: f64, jet: f64, wedge: bool,
    slab: f64, breaking: f64, shape: f64, edge: f64, c: f64,
) -> f64 {
    let r = Column { u, release_clock: clock, h, supply, rz, jet, wedge,
        slab, breaking, shape, edge, ..Column::default() };
    let b = (edge - PI).max(0.);
    if b == 0. { return 0.; }
    let tip = r.parcel(b);
    let skin = r.skin(tip);
    r.thickness(&skin, r.parcel(c), c, 1. - c / b)
}

#[no_mangle]
pub unsafe extern "C" fn jet_strip(
    u: f64, clock: f64, h: f64, supply: f64, rz: f64, jet: f64, wedge: bool,
    slab: f64, breaking: f64, shape: f64, edge: f64, crown_tangent: f64, end: f64,
) -> usize {
    let r = Column { u, release_clock: clock, h, supply, rz, jet, wedge,
        slab, breaking, shape, edge, crown_tangent, ..Column::default() };
    let b = (edge - PI).max(0.);
    let tip = r.parcel(b);
    let skin = r.skin(tip);
    for j in 0..=SHELL {
        // A requested sampling interval may end at a rounded vertex
        // coordinate. Keep its sample positions distinct from the
        // physical extent that sets jet width and liquid capacity.
        let v = (SHELL - j) as f64 / SHELL as f64;
        let c = (1. - v) * (end - PI).max(0.);
        let v = if edge == end {v} else {1. - c / b.max(1e-12)};
        let p = if j == SHELL && edge == end { tip } else { r.parcel(c) };
        let spacing = length(p.stretch, p.vy).max(1e-8);
        let depth = r.thickness(&skin, p, c, v);
        STRIP[j] = [
            r.root_height(PI + c) - 0.58 * h * c * c,
            jet_time(h) * c * p.speed, p.vy, p.speed,
            r.wet_depth(p).min(depth), depth, p.stretch / spacing, -p.vy / spacing,
        ];
    }
    SHELL
}

impl Mesh {
    // Locate the receiving surface on the very triangles submitted to
    // WebGL. This includes both the pressure head and the short chop.
    #[inline]
    fn bed(&self, i: usize, z: f64) -> f64 {
        let (mut lo, mut hi) = (0, BASE);
        while hi - lo > 1 {
            let j = (lo + hi) >> 1;
            if self.pos[j * WIDTH + i][2] as f64 > z {
                lo = j
            } else {
                hi = j
            }
        }
        let a = self.pos[lo * WIDTH + i];
        let b = self.pos[hi * WIDTH + i];
        let dz = a[2] as f64 - b[2] as f64;
        let q = sat((a[2] as f64 - z) / if dz < 0.001 { 0.001 } else { dz });
        mix(a[1] as f64, b[1] as f64, q)
    }
    fn water_column(&self, x: f64) -> WaterColumn {
        let (mut lo, mut hi) = (0, WIDTH - 1);
        while hi - lo > 1 {
            let i = (lo + hi) >> 1;
            if (self.pos[i][0] as f64) < x {
                lo = i
            } else {
                hi = i
            }
        }
        let l = self.pos[lo][0] as f64;
        let f = sat((x - l) / (self.pos[hi][0] as f64 - l));
        WaterColumn { lo, hi, f }
    }

    #[inline]
    fn vertex(
        &mut self,
        k: usize,
        r: &Column,
        y: f64,
        z: f64,
        a: f64,
        dist: f64,
        breaking: f64,
        cap: f64,
        depth: f64,
        emitted: Option<Parcel>,
    ) {
        self.pos[k] = [r.x as f32, y as f32, z as f32];
        self.field[k] = [
            a as f32,
            dist as f32,
            (y / (2. * r.h)) as f32,
            breaking as f32,
        ];
        self.cap[k] = [cap as f32, depth as f32];
        // Time of flight from the crest on both sides of the sheet.
        let outer = k / WIDTH > LAST;
        let c = if outer {
            positive(2. * r.edge - a - PI)
        } else {
            positive(a - PI)
        };
        self.jet[k] = [(c * jet_time(r.h)) as f32, if outer { 1. } else { 0. }];
        self.liquid[k] = if c > 0. && !r.spill && k / WIDTH <= LAST + ROUND + SHELL {
            let p = emitted.unwrap_or_else(|| r.parcel(c));
            [p.speed as f32, p.thinning() as f32]
        } else { [0.; 2] };
    }

    fn column(
        &mut self,
        i: usize,
        spill: bool,
        time: f64,
        developed: f64,
        water: &Water,
        flats: &[f64; TROUGH],
        samples: &[[f64; 3]; LAST - TROUGH + 1],
        returns: &[f64; EXTRA],
        chop_rows: &[ChopPhase; LAST - TROUGH],
        rear_rows: &[RearChopPhase; BACK],
        count: &mut usize,
        x: f64,
        pair: Option<&Train>,
        cuts: Option<&mut RearPair>,
    ) {
        let (mut r, age) = crate::shape::section(x, false);
        if let Some(bounds) = water.limits {
            if r.edge > PI {
                let q = r.u / LAYER_DX;
                let row = |slot: usize, left: f64| {
                    let d = q - left;
                    if d < 0. || d >= (water.nx - 1) as f64 {
                        return [f64::NEG_INFINITY; 2];
                    }
                    let i = d as usize;
                    [bounds[slot][i], bounds[slot][i + 1]]
                };
                let [a0, a1] = row(0, water.left_a);
                let [b0, b1] = row(1, water.left_b);
                // All columns are registered to integer beach stations.
                let along = q - crate::floor(q);
                r.edge = attached_tip(r.edge, r.release_clock, r.h, a0, a1, b0, b1, along, water.f);
            }
        }
        let past=pair.and_then(|w| w.before.map(|p| (p.section(x,true).0,p.t-1.,w.previous_spacing)));
        let join = past.as_ref().map(|_| {
            let first = r.join_angle(JOIN_START)-flats[JOIN_FRONT];
            let end = JOIN_FRONT+JOIN_STEPS;
            let scale = r.join_angle(JOIN_END)/flats[end];
            (first,scale)
        });
        let launch = if spill {
            0.
        } else {
            r.jet_slope() / jet_time(r.h.max(0.1))
        };
        self.skin[i] = [
            r.rz as f32,
            r.shift as f32,
            launch as f32,
            (2. * r.h) as f32,
        ];
        // Additional texture rows are the inner outline of the live fold.
        // A zero optical path marks dormant and spilling columns.
        self.skin[i + WIDTH] = [0.; 4];
        self.skin[i + 2 * WIDTH] = [0.; 4];
        let front = if spill {
            crate::spray::spill_edge(&r, time, age).0
        } else {
            0.
        };
        let rim = r.rim(time);
        let depth = if spill { front } else { r.crown(time) };
        let lateral_chop = (r.edge == PI || water.nx != 0)
            .then(|| CHOP.map(|[_, along, _, _]| sine_cosine(along * r.u)));
        let phase_roundoff = 128. * f64::EPSILON * (1. + time.abs() + r.u.abs());
        let mut flight = positive(r.edge - PI);
        let mut reach = r.jet_run(flight);
        let mut clear = 1.;
        let mut remaining = 0.;
        let mut tip = Point {
            y: 0.,
            z: 0.,
            air: 0.,
            height: 0.,
            emitted: None,
            throw: 0.,
        };
        for j in 0..=LAST {
            if j == BASE + 1 && water.nx != 0 && r.edge > PI + 1.22 {
                // Use the lower surface built so far to truncate the falling
                // lip. Same 14 bisections as plunge.jetLimit with tip callback.
                let free = r.edge;
                let b = free - PI;
                let gap = |q: f64| {
                    let p = r.point(PI + q, time, developed, rim, water);
                    p.y - self.bed(i, p.z)
                };
                let edge = if gap(b) < 0. {
                    let (mut lo, mut hi) = (1.12, b);
                    for _ in 0..14 {
                        let mid = 0.5 * (lo + hi);
                        if gap(mid) > 0. {
                            lo = mid
                        } else {
                            hi = mid
                        }
                    }
                    PI + lo
                } else {
                    free
                };
                if edge != free {
                    remaining = (free - edge) * jet_time(r.h);
                    flight = positive(edge - PI);
                    reach = r.jet_run(flight);
                }
                r.edge = edge;
                let p = r.point(edge, time, developed, rim, water);
                clear = if edge == free {
                    positive(p.y - self.bed(i, p.z))
                } else {
                    0.
                };
                if edge < free {
                    let age = edge - PI;
                    let speed = sqrt(1.16 * 9.81 * r.h) * age;
                    let wet = smooth((free - edge) * 1.16 * r.h * age / 0.48);
                    self.contact_at[*count]=i;
                    self.contacts[*count] = [r.x, p.y, p.z, speed, wet];
                    *count += 1;
                }
            }
            let mut angles = None;
            let a = if j < TROUGH {
                if let Some((offset,scale)) = join {
                    if j < JOIN_FRONT {
                        flats[j]+offset*(j as f64/JOIN_FRONT as f64)
                    } else if j <= JOIN_FRONT+JOIN_STEPS {
                        r.join_angle(join_z(j-JOIN_FRONT))
                    } else {
                        flats[j]*scale
                    }
                } else {flats[j]}
            } else if r.edge == PI || (water.nx != 0 && j <= BASE) {
                let [a, sin_a, cos_a] = samples[j - TROUGH];
                angles = Some([sin_a, cos_a]);
                a
            } else if water.nx == 0 {
                r.edge * (j - TROUGH) as f64 / (LAST - TROUGH) as f64
            } else {
                // Keep the high-curvature shoulder independent of lip advance.
                let v = (j - BASE) as f64 / (LAST - BASE) as f64;
                1.5 + (PI - 1.5) * v * (1.7 - 0.7 * v) + (r.edge - PI) * v * v * v
            };
            // Fixed attached angles share the capillary phases. The
            // variable projectile rows and final lip use the direct path.
            let cached_chop = if j < LAST && angles.is_some() {
                lateral_chop.map(|along| shared_chop(along, chop_rows[j - TROUGH]))
            } else { None };
            tip = r.point_on_chart(a, time, developed, rim, water, angles, cached_chop);
            if cached_chop.is_some() {
                let error = phase_roundoff + 32. * f64::EPSILON * (tip.y.abs() + tip.z.abs());
                let height = 2. * r.h;
                if !same_rounding(tip.y, error) || !same_rounding(tip.z, error)
                    || !same_rounding(tip.y / height, error * (1. + 1. / height))
                {
                    tip = r.point_on_chart(a, time, developed, rim, water, angles, None);
                }
            }
            if j<TROUGH {
                if let Some((ref old,t,spacing))=past {
                    let z=tip.z-r.rz-r.shift;
                    let local = z-spacing;
                    // As for the shoulder below, use the carrier for
                    // lighting and keep the full ripple in the mesh.
                    let blend=smooth((z-2.)/(JOIN_END-2.));
                    let (detail,_,carrier) = if local <= -old.run(PI,0.,-1.) {
                        old.shoulder_detail(local,t)
                    } else {
                        let h=old.far_rise(local,t)+tip.y;
                        (h,0.,h)
                    };
                    self.flat_y[i+j*WIDTH]=mix(tip.y,carrier,blend) as f32;
                    tip.y=mix(tip.y,detail,blend);
                }
            }
            let k = i + j * WIDTH;
            let age = positive(a - PI);
            let margin = if r.spill {
                (r.edge - a) * 6.
            } else {
                positive(PI - a) * 6.
                    + length(
                        0.58 * r.h * (flight * flight - age * age),
                        reach - tip.throw,
                    )
            };
            self.vertex(
                k,
                &r,
                tip.y,
                tip.z,
                a,
                margin,
                r.breaking,
                smooth((a - 2.37) / 0.72),
                depth,
                tip.emitted,
            );
            self.hit[k] = [
                tip.air as f32,
                tip.height as f32,
                (r.broken * smooth((a + 1.62) / 1.48)) as f32,
            ];
        }
        self.crest(i, &r, tip, time, developed, rim, clear, remaining, water, returns, rear_rows, pair, cuts);
    }

    // Close the finite-thickness jet around a rounded nose and return down
    // the outer shoulder. The shell adds no extra rideable water.
    fn crest(
        &mut self,
        i: usize,
        r: &Column,
        tip: Point,
        t: f64,
        dev: f64,
        rim: f64,
        clear: f64,
        remaining: f64,
        water: &Water,
        returns: &[f64; EXTRA],
        rear_rows: &[RearChopPhase; BACK],
        pair: Option<&Train>,
        cuts: Option<&mut RearPair>,
    ) {
        let mut k = i + LAST * WIDTH;
        for j in 1..=EXTRA {
            self.hit[k + j * WIDTH] = [0.; 3];
        }
        if r.spill {
            // A spilling crown spends every return row on the rideable back.
            let front = self.cap[k][1] as f64;
            for j in 1..=EXTRA {
                let l = returns[j - 1];
                let a = PI + l / r.back_scale();
                let p = r.point(a, t, dev, rim, water);
                k += WIDTH;
                self.vertex(
                    k,
                    r,
                    p.y,
                    p.z,
                    a,
                    l,
                    r.breaking * (1. - smooth(l / 9.)),
                    1. - smooth(l / 7.),
                    front,
                    None,
                );
            }
            return;
        }
        let b = r.edge - PI;
        let lip = r.parcel(b);
        let skin = r.skin(lip);
        let mass = skin.mass;
        let (mut last_y, mut last_z, mut distance, mut barrel) = (tip.y, tip.z, 0., 0.);
        if mass == 0. {
            for _ in 0..ROUND + SHELL {
                k += WIDTH;
                self.vertex(k, r, tip.y, tip.z, r.edge, 0., r.breaking, 1., 0., None);
            }
        } else {
            let flow = jet_time(r.h);
            barrel = skin.crown;
            let jet = lip.stretch * flow;
            let nose = skin.nose;
            let free = smooth(clear / (nose + 0.05));
            let up = -1.16 * r.h * b;
            let forward = jet;
            let len = length(up, forward);
            let dy = up / len;
            let dz = forward / len;
            // The inside touches first. The ventilated outer skin still
            // has a short distance to fall. Trace that continuation to
            // the receiving triangles, limited by the oldest emission
            // actually present. No extra liquid flux or impulse. Leave
            // the solved outer strip registered at its original label.
            let outer_y=tip.y+2.*nose*dz+r.root_offset(b, lip, -2.*nose*dy);
            let outer_z=tip.z-2.*nose*dy;
            let mut flight=0.;
            if remaining>0. && outer_y>self.bed(i,outer_z) {
                let gap=|dt:f64| outer_y+dt*(lip.vy-4.905*dt)-self.bed(i,outer_z+dt*lip.speed);
                if gap(remaining)>0. { flight=remaining; }
                else {
                    let mut top=remaining;
                    for _ in 0..10 {
                        let mid=0.5*(flight+top);
                        if gap(mid)>0. { flight=mid; } else { top=mid; }
                    }
                }
            }
            for j in 1..=ROUND {
                let v = j as f64 / ROUND as f64;
                let axial = nose * free * sin(PI * v);
                let radial = nose * (1. - cos(PI * v));
                // Fold the last two fringe segments down the outboard
                // side, preserving the free semicircle as immersion goes
                // to zero. The other segments round off the impact foot.
                let closed = if flight>0. { smooth(flight * -lip.vy / (2.*nose*dz).max(1e-5)) } else { 0. };
                let ratio = if j<ROUND { j as f64/(ROUND-1) as f64 } else { 1. };
                let r2 = mix(radial,2.*nose*ratio,closed);
                let dt=if j<ROUND { flight*ratio*ratio } else { 0. };
                let z = tip.z + dz * axial - dy * r2 + dt*lip.speed;
                let mut y = tip.y + dy * axial + dz * r2 + r.root_offset(b, lip, dz * axial - dy * r2) + dt*(lip.vy-4.905*dt);
                if clear < 0.6 {
                    y = y.max(self.bed(i, z))
                }
                k += WIDTH;
                self.vertex(k, r, y, z, r.edge, 0., r.breaking, 1., 2. * nose, Some(lip));
                // Continue the material coordinate around the half circle.
                // All rows coincide in emission time at this rim.
                self.jet[k][1] = v as f32;
            }
            last_y = self.pos[k][1] as f64;
            last_z = self.pos[k][2] as f64;
            // Before projection all return rows share the crown sample.
            // Keep their separate shell offsets and UVs even at zero age.
            let root_sample = (b == 0.).then(|| r.point(PI, t, dev, rim, water));
            for j in 1..=SHELL {
                let v = j as f64 / SHELL as f64;
                let c = b * (1. - v);
                let p = root_sample.unwrap_or_else(|| r.point(PI + c, t, dev, rim, water));
                let parcel = p.emitted.unwrap_or(lip);
                let ny = parcel.stretch * flow;
                let nz = 1.16 * r.h * c;
                let depth = r.thickness(&skin, parcel, c, v);
                // Sample the same corrected parcel at the root, mid-flight
                // and wet tip. The aerated offset belongs to the outside.
                if j == SHELL / 2 {
                    self.skin[i + 2 * WIDTH] = [p.y as f32, p.z as f32, depth as f32, 0.];
                } else if j == SHELL {
                    self.skin[i + WIDTH] = [p.y as f32, p.z as f32, tip.y as f32, tip.z as f32];
                }
                let offset = depth / length(ny, nz);
                let z = p.z + nz * offset;
                let mut y = p.y + ny * offset + r.root_offset(c, parcel, nz * offset);
                if clear < 0.6 {
                    y = y.max(self.bed(i, z))
                }
                distance += length(y - last_y, z - last_z);
                last_y = y;
                last_z = z;
                k += WIDTH;
                self.vertex(k, r, y, z, r.edge + b * v, distance, r.breaking, 1., depth, Some(parcel));
                self.hit[k] = [0., 0., 0.];
            }
        }
        // The inside sees the same geometric thickness at a given material
        // label as the aerated outer skin. Interpolate its actual offset
        // after closing the rounded nose. No copy or second wave query.
        if b > 0. && mass > 0. {
            let shell = i + (LAST + ROUND) * WIDTH;
            for j in (BASE + 1..=LAST).rev() {
                let key = i + j * WIDTH;
                let c = (self.field[key][0] as f64 - PI).max(0.);
                if c == 0. {
                    break;
                }
                let s = (1. - c / b).clamp(0., 1.) * SHELL as f64;
                let n = (s as usize).min(SHELL - 1);
                let base = shell + n * WIDTH;
                self.cap[key][1] = mix(
                    self.cap[base][1] as f64,
                    self.cap[base + WIDTH][1] as f64,
                    s - n as f64,
                ) as f32;
            }
        }
        // rearHeight uses the *filtered* swell. Anchor its first metres at
        // the detailed shell seam before blending toward the horizon.
        let ridge = -r.run(PI, sin(PI), -1.);
        let rear = crate::shape::section(r.x, true).0;
        let age = t - 1.;
        let next=pair.map(|w| (w.after.section(r.x,true).0,w.after.t-1.,w.spacing));
        let align = cuts.is_some();
        let rear_phase = (next.is_none() && !align).then(||
            REAR_CHOP.map(|[_, along, run, time]| sine_cosine(along * rear.u + run * ridge + time * age)));
        let roundoff = 128. * f64::EPSILON * (1. + age.abs() + rear.u.abs());
        let pair = cuts.and_then(|c| c.sample(r));
        for j in 1..=BACK {
            let l = if let Some((_,_,spacing)) = next {
                // Same nine z coordinates as the following front. Stretch
                // the remaining rows monotonically to the crown and horizon.
                let root = last_z-r.rz-r.shift + spacing;
                if j < JOIN_REAR {
                    returns[j-1]*(root-JOIN_START)/returns[JOIN_REAR-1]
                } else if j <= JOIN_REAR+JOIN_STEPS {
                    root-join_z(j-JOIN_REAR)
                } else {
                    let end=JOIN_REAR+JOIN_STEPS;
                    let v=(j-end) as f64/(BACK-end) as f64;
                    root-JOIN_END + 34.*v + (returns[BACK-1]-root+JOIN_END-34.)*pow(v,18.)
                }
            } else {returns[j-1]};
            let z = if next.is_some(){last_z-l-r.rz-r.shift}else{ridge-l};
            let cached = rear_phase.map(|phase| {
                let row = rear_rows[j - 1];
                let term = |i: usize| REAR_CHOP[i][0]
                   * (phase[i][0] * row[i][1] + phase[i][1] * row[i][0]);
                term(0) + term(1) + term(2)
            });
            let (mut surface, _, mut carrier) = rear.shoulder_cached(z, age, cached);
            if let Some((ref ahead,t,spacing))=next {
                let remote=last_z-l-r.rz-r.shift+spacing;
                let rise=ahead.far_rise(remote,t);
                surface+=rise;
                carrier+=rise;
            }
            let blend = smooth(l / (3.4 + 1.6 * r.shelf));
            // Differentiate the carrier at the Z where it was sampled.
            // Otherwise an irregular jet rim extrudes across the whole back.
            let mut y = mix(last_y, surface, blend);
            if cached.is_some() {
                let error = roundoff + 32. * f64::EPSILON * (y.abs() + z.abs() + l.abs());
                let h = 2. * r.h;
                if !same_rounding(y, error) || !same_rounding(y / h, error * (1. + 1. / h)) {
                    y = mix(last_y, rear.shoulder_detail(z, age).0, blend);
                }
            }
            let mut y_base = mix(last_y, carrier, blend);
            let mut z_base = mix(last_z - l, r.rz + r.shift + z, blend);
            if let Some((left, right, f, fade)) = pair {
                if j <= CONTACT_ROWS {
                    // Retain the shell seam and match the swimmer’s cuts
                    // fully from the third row back.
                    let w = fade * smooth(j as f64 / 3.);
                    let at = |d: usize| mix(left[j - 1][d], right[j - 1][d], f);
                    y = mix(y, at(0), w);
                    z_base = mix(z_base, at(1), w);
                    y_base = mix(y_base, at(2), w);
                }
            }
            self.shoulder_yz[(j - 1) * WIDTH + i] = [y_base as f32, z_base as f32];
            k += WIDTH;
            let position_z = if align { z_base } else { last_z - l };
            self.vertex(
                k,
                r,
                y,
                position_z,
                r.edge + b + l / 8.,
                distance + l,
                r.breaking,
                1. - smooth((l - 2.) / 8.),
                barrel + l * 0.38,
                None,
            );
            // Negative labels give metres behind the root. The rear
            // shoulder has no flight time or jet velocity.
            // Supply its exact wave-frame Z for the per-pixel chop gradient.
            let label_z = if align { position_z - r.rz - r.shift } else { z };
            self.jet[k] = [-l as f32, label_z as f32];
        }
    }

    #[inline]
    fn normal_point(&self, k: usize, prior: bool) -> [f32; 3] {
        let mut p = self.pos[k];
        const START: usize = LEN - BACK * WIDTH;
        if prior && k < TROUGH*WIDTH {
            p[1]=self.flat_y[k];
        } else if k >= START && self.jet[k][0] < 0. {
            [p[1], p[2]] = self.shoulder_yz[k - START];
        }
        p
    }

    // Finite differences use already rounded f32 positions, matching
    // PlaneGeometry's winding. Coincident rows have an upward normal.
    fn normals(&mut self, prior: bool) {
        for j in 0..=LAST + EXTRA {
            let base = j * WIDTH;
            let below = if j == 0 { base } else { base - WIDTH };
            let above = if j == LAST + EXTRA {
                base
            } else {
                base + WIDTH
            };
            for i in 0..WIDTH {
                let k = base + i;
                let l = self.normal_point(if i == 0 { k } else { k - 1 }, prior);
                let r = self.normal_point(if i == WIDTH - 1 { k } else { k + 1 }, prior);
                let b = self.normal_point(below + i, prior);
                let t = self.normal_point(above + i, prior);
                let ax = r[0] as f64 - l[0] as f64;
                let ay = r[1] as f64 - l[1] as f64;
                let az = r[2] as f64 - l[2] as f64;
                let by = t[1] as f64 - b[1] as f64;
                let bz = t[2] as f64 - b[2] as f64;
                self.normal[k] = if by == 0. && bz == 0. {
                    [0., 1., 0.]
                } else {
                    let x = by * az - bz * ay;
                    let y = bz * ax;
                    let z = -by * ax;
                    let s = 1. / sqrt(x * x + y * y + z * z + 1e-16);
                    [(x * s) as f32, (y * s) as f32, (z * s) as f32]
                };
            }
        }
    }
}

// Optical footprint of the aerated edge, between the curled nose's
// inner and outer skins. The ballistic water source is still the wet core.
// Divide the visible contact into three strips of equal projected width.
pub fn contact(i: usize) -> ([f64; 5], [[f64; 2]; 3]) {
    let m=unsafe { &*addr_of!(OUT) };
    let k=m.contact_at[i];
    let contact=m.contacts[i];
    let z=contact[2];
    let width=m.pos[k+(LAST+ROUND)*WIDTH][2].max(m.pos[k+(LAST+ROUND-1)*WIDTH][2]) as f64-z;
    let foot=core::array::from_fn(|j|{
        let p=z + width*(j as f64+0.5)/3.;
        [m.bed(k,p),p]
    });
    (contact,foot)
}

#[no_mangle]
pub extern "C" fn water_at(x: f64, z: f64) -> f64 {
    water_column(x).at(z)
}

// A render-only column sampler. Look up the X bracket once and use
// it within the current sea_build; do not hold a borrow of the mesh.
pub(crate) struct WaterColumn {
    lo: usize,
    hi: usize,
    f: f64,
}

impl WaterColumn {
    #[inline]
    pub(crate) fn at(&self, z: f64) -> f64 {
        let mesh = unsafe { &*addr_of!(OUT) };
        mix(mesh.bed(self.lo, z), mesh.bed(self.hi, z), self.f)
    }
}

pub(crate) fn water_column(x: f64) -> WaterColumn {
    unsafe { (&*addr_of!(OUT)).water_column(x) }
}

struct Train {
    before: Option<crate::shape::Wave>,
    after: crate::shape::Wave,
    spacing: f64,
    previous_spacing: f64,
}

// Reconstruct the same beach-fixed rear cuts as wash.js. The visible
// triangular sheet interpolates between columns. A falling rider samples
// between fixed cuts, so evaluating the short chop directly at each
// display vertex can otherwise put air above a submerged face.
const CONTACT_ROWS: usize = 24;
type RearCut = [[f64; 3]; CONTACT_ROWS];

#[no_mangle]
pub extern "C" fn rear_rows() -> usize {
    CONTACT_ROWS
}

#[no_mangle]
pub extern "C" fn rear_station(j: f64) -> f64 {
    j + j * j * 0.10
}

// Keep monotone spacing and the same distant horizon beyond the cut.
fn release_station(j: usize) -> f64 {
    if j <= CONTACT_ROWS {
        return rear_station(j as f64);
    }
    let step = (j - CONTACT_ROWS) as f64;
    let n = (BACK - CONTACT_ROWS) as f64;
    let inner = rear_station(CONTACT_ROWS as f64);
    let slope = 1. + 0.20 * CONTACT_ROWS as f64;
    inner + slope * step + (393. - inner - slope * n) * (step / n) * (step / n)
}

fn shore_cut(world_x: f64) -> RearCut {
    let frame = crate::shape::render_frame();
    let x = world_x - frame.travel;
    let r = frame.section(x, false).0;
    let filtered = frame.section(x, true).0;
    let crest = -r.run(PI, sin(PI), -1.);
    let root = 2. * r.h + r.root_height(PI) + r.crown(frame.t);
    core::array::from_fn(|i| {
        let l = rear_station((i + 1) as f64);
        let z = crest - l;
        let (y, _, base) = filtered.shoulder_detail(z, frame.t - 1.);
        let w = smooth(l / (3.4 + 1.6 * r.shelf));
        [mix(root, y, w), r.rz + r.shift + z, mix(root, base, w)]
    })
}


// At most two adjacent beach stations are live while the display sweeps X.
struct RearPair {
    spacing: f64,
    index: i32,
    left: RearCut,
    right: RearCut,
}

impl RearPair {
    fn new(spacing: f64) -> Self {
        Self { spacing, index: i32::MIN, left: [[0.; 3]; CONTACT_ROWS], right: [[0.; 3]; CONTACT_ROWS] }
    }

    fn sample(&mut self, r: &Column) -> Option<(&RearCut, &RearCut, f64, f64)> {
        // Leave distant water continuous and blend across a few metres
        // outside the part of the mesh used to show the swimmer.
        if r.x.abs() >= 9. { return None; }
        let grid = r.u / self.spacing;
        let index = crate::floor(grid) as i32;
        if index != self.index {
            self.left = if index == self.index + 1 {
                self.right
            } else {
                shore_cut(index as f64 * self.spacing)
            };
            self.right = shore_cut((index + 1) as f64 * self.spacing);
            self.index = index;
        }
        let f = grid - index as f64;
        let fade = smooth((9. - r.x.abs()) / 5.);
        Some((&self.left, &self.right, f, fade))
    }
}

#[no_mangle]
pub unsafe extern "C" fn sea_build(
    t: f64,
    developed: f64,
    spill: bool,
    foam: usize,
    offset: f64,
    a: usize,
    b: usize,
    left_a: f64,
    left_b: f64,
    nx: usize,
    f: f64,
    series: usize,
    period: f64,
    speed: f64,
    previous: f64,
    detached: bool,
    cut_spacing: f64,
) -> usize {
    let pair=(series>0 && !spill && period>0. && speed>0.).then(||{
        let wave=crate::shape::render_frame();
        let previous=if previous>0. {previous}else{period};
        Train {
            after:wave.sibling(-period,speed),
            before:(series>1).then(||wave.sibling(previous,speed)),
            previous_spacing:previous*speed,
            spacing:period*speed,
        }
    });
    let release_rear = !spill && pair.is_none() && cut_spacing > 0. && cut_spacing.is_finite();
    let grids = Grids {
        detached,
        foam,
        offset,
        a,
        b,
        left_a,
        left_b,
        nx,
        f,
    };
    CURRENT = grids;
    let water = grids.view();
    let mesh = &mut *addr_of_mut!(OUT);

    let mut count = 0;
    let mut flats = [0.; TROUGH];
    for j in 0..TROUGH {
        let v = (j as f64 - TROUGH as f64) / TROUGH as f64;
        flats[j] = if pair.is_some() {
            // Retain contact detail and sample the preceding shoulder.
            v*(2.4+12.*v*v+35.*pow(v,22.))
        } else {v * (2.4 + 47. * pow(v, 6.))};
    }
    let mut returns = [0.; EXTRA];
    let rows = if spill { EXTRA } else { BACK };
    for (i, distance) in returns.iter_mut().take(rows).enumerate() {
        let v = (i + 1) as f64 / rows as f64;
        *distance = if spill {
            37. * v + 86. * v * v + 285. * pow(v, 9.)
        } else if release_rear {
            release_station(i + 1)
        } else {
            if pair.is_some(){
                9.*v + 98.*v*v + 286.*pow(v,28.)
            }else{8. * v + 35. * v * v + 350. * pow(v, 7.)}
        };
    }
    // An unprojected column shares its front angles with the rest of the
    // frame. Pressure grids also hold the lowest face rows fixed through
    // lip advance. Sample the same phase spacing and host trig once.
    let samples = core::array::from_fn(|j| {
        let row = j + TROUGH;
        let theta = if nx == 0 {
            PI * j as f64 / (LAST - TROUGH) as f64
        } else if row <= BASE {
            j as f64 / 16.
        } else {
            let v = (row - BASE) as f64 / (LAST - BASE) as f64;
            1.5 + (PI - 1.5) * v * (1.7 - 0.7 * v)
        };
        [theta, sin(theta), cos(theta)]
    });
    let chop_rows = core::array::from_fn(|i| {
        let a = samples[i][0];
        let b = 7. * a - 1.6 * t;
        CHOP.map(|[_, _, chart, time]| sine_cosine(chart * b + time * t))
    });
    let rear_rows = if !spill && pair.is_none() && !release_rear {
        core::array::from_fn(|i|
            REAR_CHOP.map(|[_, _, run, _]| sine_cosine(-run * returns[i])))
    } else {
        [[[0.; 2]; 3]; BACK]
    };
    let sampling = Sampling::new(spill);
    let mut cuts = release_rear.then(|| RearPair::new(cut_spacing));
    for i in 0..WIDTH {
        mesh.column(
            i,
            spill,
            t,
            developed,
            &water,
            &flats,
            &samples,
            &returns,
            &chop_rows,
            &rear_rows,
            &mut count,
            sampling.at(i),
            pair.as_ref(),
            cuts.as_mut(),
        );
    }
    mesh.normals(series>1 && pair.is_some());
    count
}

impl Column {
    // Historical spray launches sample the undisturbed chart, before
    // either of the current frame's dynamic fields was attached.
    pub fn bare(&self, a: f64, t: f64, developed: f64) -> (f64, f64) {
        let empty = Water { limits: None,
            foam: &[],
            offset: 0.,
            a: &[],
            b: &[],
            left_a: 0.,
            left_b: 0.,
            nx: 0,
            f: 0.,
        };
        let p = self.point(a, t, developed, self.rim(t), &empty);
        (p.y, p.z)
    }
}

pub fn layer_sample(u: f64, z: f64) -> (f64, f64, f64, f64) {
    let grids = unsafe { CURRENT };
    let w = unsafe { grids.view() };
    let [h, x, z, e] = w.layer(u, z, [0, 1, 2, 3]);
    (h, x, z, aeration(e))
}

// Camera-only clearance. Every row of a column has the same X. In each
// slab, subtract the Y,Z of the sightline at X. The boom now pierces
// a triangle iff its projected triangle contains (0,0). Include near
// misses at the three edges so an approaching curl eases the lens in.
// The soft margin is for framing. JS limits the final zoom after smoothing.
#[no_mangle]
pub unsafe extern "C" fn sea_boom(x: f64, y: f64, z: f64, dx: f64, dy: f64, dz: f64) -> f64 {
    let len = sqrt(dx * dx + dy * dy + dz * dz);
    if dx.abs() < 1. || len < 2.6 {
        return 1.;
    }
    let pos = &(*addr_of!(OUT)).pos;
    let mut limit = len;
    let at = |i: usize| (pos[i][0] as f64 - x) / dx;
    for i in 0..WIDTH - 1 {
        let (u, v) = (at(i), at(i + 1));
        let lo = u.min(v) * len;
        let hi = u.max(v) * len;
        if hi < 1.55 || lo > limit + 0.55 {
            continue;
        }
        let y0 = y + dy * u;
        let z0 = z + dz * u;
        let y1 = y + dy * v;
        let z1 = z + dz * v;
        let range = sqrt((limit + 0.55 - lo).max(0.) / 8.);
        let mut a = [0.0_f64; 3];
        let mut b = a;
        for j in 0..LAST + 1 + EXTRA {
            let k = j * WIDTH + i;
            let c = [pos[k][1] as f64 - y0, pos[k][2] as f64 - z0, u * len];
            let d = [
                pos[k + 1][1] as f64 - y1,
                pos[k + 1][2] as f64 - z1,
                v * len,
            ];
            if j > 0
                && a[0].min(b[0]).min(c[0]).min(d[0]) <= range
                && a[0].max(b[0]).max(c[0]).max(d[0]) >= -range
                && a[1].min(b[1]).min(c[1]).min(d[1]) <= range
                && a[1].max(b[1]).max(c[1]).max(d[1]) >= -range
            {
                for [p, q, r] in [[a, c, b], [c, d, b]] {
                    let cross = |s: [f64; 3], t: [f64; 3]| s[0] * t[1] - s[1] * t[0];
                    let (l, m, n) = (cross(q, r), cross(r, p), cross(p, q));
                    if l.min(m).min(n) >= 0. || l.max(m).max(n) <= 0. {
                        let area = l + m + n;
                        if area.abs() > 1e-15 {
                            let hit = (p[2] * l + q[2] * m + r[2] * n) / area;
                            limit = limit.min(hit - 0.55);
                        }
                    }
                    for (s, t) in [(p, q), (q, r), (r, p)] {
                        let (h, g) = (t[0] - s[0], t[1] - s[1]);
                        let f = (-(s[0] * h + s[1] * g) / (h * h + g * g).max(1e-15)).clamp(0., 1.);
                        let (yy, zz) = (s[0] + f * h, s[1] + f * g);
                        let reach = s[2] + f * (t[2] - s[2]);
                        // Taper the clearance corridor near the rider.
                        let width = (reach * 0.26).clamp(0.23, 1.);
                        limit =
                            limit.min(reach - 0.55 + 8. * (yy * yy + zz * zz) / (width * width));
                    }
                }
            }
            a = c;
            b = d;
        }
    }
    limit.max(0.) / len
}
