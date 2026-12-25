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
const EXTRA: usize = ROUND + SHELL + BACK;
#[no_mangle]
pub extern "C" fn sea_width() -> usize {
    WIDTH
}

// Invert a smooth density distribution rather than centring the entire
// resolution budget on the player. Both the advancing lip and the rider
// have sub-metre spacing even after a long run in opposite directions.
// The tail covers the whitewater return. Keep the mapping monotone when
// these regions overlap. No camera or board state enters the wave solver.
struct Sampling {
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
    }
    fn new(spill: bool) -> Self {
        let w = crate::shape::render_frame();
        let mut sampler = Sampling {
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
    skin: [[f32; 4]; WIDTH],
    // Source coordinates for the low-frequency shoulder normal only.
    // Retain every original short ripple in the positions and contact data.
    shoulder_yz: [[f32; 2]; BACK * WIDTH],
    contacts: [[f64; 5]; WIDTH],
}
static mut OUT: Mesh = Mesh {
    pos: [[0.; 3]; LEN],
    normal: [[0.; 3]; LEN],
    field: [[0.; 4]; LEN],
    cap: [[0.; 2]; LEN],
    hit: [[0.; 3]; LEN],
    jet: [[0.; 2]; LEN],
    liquid: [[0.; 2]; LEN],
    skin: [[0.; 4]; WIDTH],
    shoulder_yz: [[0.; 2]; BACK * WIDTH],
    contacts: [[0.; 5]; WIDTH],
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
#[derive(Copy, Clone)]
struct Grids {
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

#[derive(Clone, Copy)]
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
}
#[derive(Clone, Copy)]
struct Point {
    y: f64,
    z: f64,
    height: f64,
    air: f64,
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
        let seam = 132. - u - 4.5 * launch;
        let g = exp(-seam * seam / (17.5 * 17.5));
        let part = 0.7 + 0.3 * cos(0.145 * seam);
        let r = ((launch - 1.8) / 3.).clamp(0., 1.);
        cross = g * part * smooth(r);
        let dc =
            4.5 * g * smooth(r) * (-2. * seam * part / (17.5 * 17.5) - 0.0435 * sin(0.145 * seam))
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
    // The rearHeight/rearChop profile shared by the back mesh and
    // board spray. Return the height and the long-wave slope dy/dz.
    #[inline]
    pub(crate) fn shoulder(&self, z: f64, age: f64) -> (f64, f64) {
        let (y, slope, _) = self.shoulder_detail(z, age);
        (y, slope)
    }
    #[inline]
    fn shoulder_detail(&self, z: f64, age: f64) -> (f64, f64, f64) {
        let u = self.u;
        let crest = -self.run(PI, sin(PI), -1.);
        let scale = sqrt((self.h + 2.) / 8.);
        let cap = smooth((self.shape - 0.41) / 0.31)
            * scale
            * (0.41 + (0.64 + 0.64 * self.slab) * self.breaking);
        let width = 19. * scale;
        let q = positive(crest - z) / width;
        let rise = (2. * self.h + cap - self.datum) * exp(-(q * q));
        let chop = 0.073 * sin(0.7 * u - 1.2 * z + age * 2.13)
            + 0.055 * sin(2.4 * u + 1.94 * z + age * 3.73)
            + 0.032 * sin(3.2 * u - 0.72 * z - age * 2.6);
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
    #[inline]
    pub(crate) fn back_scale(&self) -> f64 {
        (1. - self.shape) * self.width + self.arc - self.rz * self.shape
    }
    #[inline]
    fn rim(&self, t: f64) -> f64 {
        0.082 * sin(3.6 * self.u + t * 5.5)
            + 0.155 * sin(1.33 * self.u + t * 2.73)
            + 0.036 * sin(7.52 * self.u - t * 3.9)
    }

    // shape.profile at full detail, including the chop in the mean-flow
    // frame. Keep the unshifted run for the pressure-field coordinates.
    fn point(&self, a: f64, t: f64, developed: f64, rim: f64, water: &Water) -> Point {
        let u = self.u;
        let (mut y, mut z, run, f, c);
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
            f = sin(a);
            c = cos(a);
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
                z = self.rz + run + self.jet_run(curl) + self.shift;
                y = self.h * (2. - 0.58 * curl * curl);
                f = sin(a);
                c = cos(a);
            }
        }
        if a > -0.96 {
            let k = smooth((a + 0.96) / 1.75);
            let r = smooth((a - 2.12) / 1.86) * developed * rim;
            let b = 7. * a - 1.6 * t;
            let chop = 0.049 * sin(0.84 * u + 1.31 * b - 3.91 * t)
                + 0.027 * sin(-1.95 * u + 0.85 * b - 4.57 * t)
                + 0.014 * sin(2.94 * u - 1.65 * b - 5.75 * t)
                + 0.035 * sin(-0.57 * u - 0.56 * b - 2.8 * t);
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
        Point { y, z, height, air }
    }
    pub fn profile(&self, a: f64, t: f64, developed: f64) -> (f64, f64) {
        let grids = unsafe { CURRENT };
        let p = self.point(a, t, developed, self.rim(t), &unsafe { grids.view() });
        (p.y, p.z)
    }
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
    fn water(&self, x: f64, z: f64) -> f64 {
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
        mix(self.bed(lo, z), self.bed(hi, z), f)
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
            let p = r.parcel(c);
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
        count: &mut usize,
        x: f64,
    ) {
        let (mut r, age) = crate::shape::section(x, false);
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
        let front = if spill {
            crate::spray::spill_edge(&r, time, age).0
        } else {
            0.
        };
        let rim = r.rim(time);
        let depth = if spill { front } else { r.crown(time) };
        let mut flight = positive(r.edge - PI);
        let mut reach = r.jet_run(flight);
        let mut clear = 1.;
        let mut tip = Point {
            y: 0.,
            z: 0.,
            air: 0.,
            height: 0.,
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
                if edge < free && r.x.abs() < 38. {
                    let age = edge - PI;
                    let speed = sqrt(1.16 * 9.81 * r.h) * age;
                    let wet = smooth((free - edge) * 1.16 * r.h * age / 0.48);
                    self.contacts[*count] = [r.x, p.y, p.z, speed, wet];
                    *count += 1;
                }
            }
            let a = if j < TROUGH {
                flats[j]
            } else if water.nx == 0 {
                r.edge * (j - TROUGH) as f64 / (LAST - TROUGH) as f64
            } else if j <= BASE {
                (j - TROUGH) as f64 / 16.
            } else {
                // Keep the high-curvature shoulder independent of lip advance.
                let v = (j - BASE) as f64 / (LAST - BASE) as f64;
                1.5 + (PI - 1.5) * v * (1.7 - 0.7 * v) + (r.edge - PI) * v * v * v
            };
            tip = r.point(a, time, developed, rim, water);
            let k = i + j * WIDTH;
            let age = positive(a - PI);
            let margin = if r.spill {
                (r.edge - a) * 6.
            } else {
                positive(PI - a) * 6.
                    + length(
                        0.58 * r.h * (flight * flight - age * age),
                        reach - if age > 0. { r.jet_run(age) } else { 0. },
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
            );
            self.hit[k] = [
                tip.air as f32,
                tip.height as f32,
                (r.broken * smooth((a + 1.62) / 1.48)) as f32,
            ];
        }
        self.crest(i, &r, tip, time, developed, rim, clear, water);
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
        water: &Water,
    ) {
        let mut k = i + LAST * WIDTH;
        for j in 1..=EXTRA {
            self.hit[k + j * WIDTH] = [0.; 3];
        }
        if r.spill {
            // A spilling crown spends every return row on the rideable back.
            let front = self.cap[k][1] as f64;
            for j in 1..=EXTRA {
                let q = j as f64 / EXTRA as f64;
                let l = 37. * q + 86. * q * q + 285. * pow(q, 9.);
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
                );
            }
            return;
        }
        let u = r.u;
        let b = r.edge - PI;
        let mass = smooth((r.shape - 0.45) / 0.34).max(smooth(b / 0.4));
        let (mut last_y, mut last_z, mut distance, mut barrel) = (tip.y, tip.z, 0., 0.);
        if mass == 0. {
            for _ in 0..ROUND + SHELL {
                k += WIDTH;
                self.vertex(k, r, tip.y, tip.z, r.edge, 0., r.breaking, 1., 0.);
            }
        } else {
            let scale = sqrt(r.h / 6.).max(0.82).min(1.86);
            // Estimate the effective liquid flux per metre from the same
            // thickness and fall speed used in the contact calculation.
            // The smooth root is still attached to the thick parent swell.
            // Distinguish liquid thickness from the visible aerated skin.
            let flow = jet_time(r.h);
            barrel = r.crown(t);
            let jet = r.parcel(b).stretch * flow;
            let finger = 0.5 + 0.29 * sin(2.02 * u + 2.24 * t) + 0.21 * sin(4.5 * u - 3.16 * t);
            let wet_depth = |c: f64| r.wet_depth(r.parcel(c));
            let nose = mass * (0.064 * scale + (0.75 + 0.55 * finger) * wet_depth(b));
            let free = smooth(clear / (nose + 0.05));
            let up = -1.16 * r.h * b;
            let forward = jet;
            let len = length(up, forward);
            let dy = up / len;
            let dz = forward / len;
            for j in 1..=ROUND {
                let v = j as f64 / ROUND as f64;
                let axial = nose * free * sin(PI * v);
                let radial = nose * (1. - cos(PI * v));
                let z = tip.z + dz * axial - dy * radial;
                let mut y = tip.y + dy * axial + dz * radial;
                if clear < 0.6 {
                    y = y.max(self.bed(i, z))
                }
                k += WIDTH;
                self.vertex(k, r, y, z, r.edge, 0., r.breaking, 1., 2. * nose);
                // Continue the material coordinate around the half circle.
                // All rows coincide in emission time at this rim.
                self.jet[k][1] = v as f32;
            }
            last_y = self.pos[k][1] as f64;
            last_z = self.pos[k][2] as f64;
            for j in 1..=SHELL {
                let v = j as f64 / SHELL as f64;
                let c = b * (1. - v);
                let p = r.point(PI + c, t, dev, rim, water);
                let ny = r.parcel(c).stretch * flow;
                let nz = 1.16 * r.h * c;
                // A sheet thins with its local material speed (Q = d v).
                // Travel time determines the phase of the incoming ribs.
                let launch = t - flow * c;
                let ridge = 0.071 * sin(2.31 * u - 3.21 * launch)
                    + 0.043 * sin(4.07 * u + 4.23 * launch)
                    + 0.088 * sin(1.07 * u + 2.13 * launch);
                let root = 1. - smooth(c / 1.87);
                let water = mass * (0.093 * scale + 1.61 * wet_depth(c));
                let envelope = mix(water, barrel, root) * (1. + ridge * smooth(c / 0.56));
                let depth = mix(2. * nose, envelope, smooth(v / 0.32));
                let offset = depth / length(ny, nz);
                let z = p.z + nz * offset;
                let mut y = p.y + ny * offset;
                if clear < 0.6 {
                    y = y.max(self.bed(i, z))
                }
                distance += length(y - last_y, z - last_z);
                last_y = y;
                last_z = z;
                k += WIDTH;
                self.vertex(k, r, y, z, r.edge + b * v, distance, r.breaking, 1., depth);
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
        for j in 1..=BACK {
            let v = j as f64 / BACK as f64;
            let l = 8. * v + 35. * v * v + 350. * pow(v, 7.);
            let z = ridge - l;
            let (surface, _, carrier) = rear.shoulder_detail(z, age);
            let blend = smooth(l / (3.4 + 1.6 * r.shelf));
            let y = mix(last_y, surface, blend);
            // Differentiate the carrier at the Z where it was sampled.
            // Using last_z - l here extrudes the irregular, wind-blown
            // rim across the whole back as long stripes in the reflection.
            self.shoulder_yz[(j - 1) * WIDTH + i] = [
                mix(last_y, carrier, blend) as f32,
                mix(last_z - l, r.rz + r.shift + z, blend) as f32,
            ];
            k += WIDTH;
            self.vertex(
                k,
                r,
                y,
                last_z - l,
                r.edge + b + l / 8.,
                distance + l,
                r.breaking,
                1. - smooth((l - 2.) / 8.),
                barrel + l * 0.38,
            );
            // Negative labels give metres behind the root. The rear
            // shoulder has no flight time or jet velocity.
            // Supply its exact wave-frame Z for the per-pixel chop gradient.
            self.jet[k] = [-l as f32, z as f32];
        }
    }

    #[inline]
    fn normal_point(&self, k: usize) -> [f32; 3] {
        let mut p = self.pos[k];
        const START: usize = LEN - BACK * WIDTH;
        if k >= START && self.jet[k][0] < 0. {
            [p[1], p[2]] = self.shoulder_yz[k - START];
        }
        p
    }

    // Finite differences use already rounded f32 positions, matching
    // PlaneGeometry's winding. Coincident rows have an upward normal.
    fn normals(&mut self) {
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
                let l = self.normal_point(if i == 0 { k } else { k - 1 });
                let r = self.normal_point(if i == WIDTH - 1 { k } else { k + 1 });
                let b = self.normal_point(below + i);
                let t = self.normal_point(above + i);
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

pub fn contact(i: usize) -> [f64; 5] {
    unsafe { OUT.contacts[i] }
}

#[no_mangle]
pub extern "C" fn water_at(x: f64, z: f64) -> f64 {
    unsafe { (&*addr_of!(OUT)).water(x, z) }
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
) -> usize {
    let grids = Grids {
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
        flats[j] = v * (2.4 + 47. * pow(v, 6.));
    }
    let sampling = Sampling::new(spill);
    for i in 0..WIDTH {
        mesh.column(
            i,
            spill,
            t,
            developed,
            &water,
            &flats,
            &mut count,
            sampling.at(i),
        );
    }
    mesh.normals();
    count
}

impl Column {
    // Historical spray launches sample the undisturbed chart, before
    // either of the current frame's dynamic fields was attached.
    pub fn bare(&self, a: f64, t: f64, developed: f64) -> (f64, f64) {
        let empty = Water {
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
