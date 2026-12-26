// Travelling-wave section model. These site-dependent envelopes prescribe
// the incoming swell. The impact layer evolves separately in water.rs.
use crate::math::{smooth, sq};
use crate::sea::Column;
use crate::{cos, exp, sin, sqrt};
use core::f64::consts::PI;
pub(crate) fn slab_at(u: f64, clock: f64, tahiti: bool, ledge: bool) -> f64 {
    if tahiti {
        // Concentrate the heavy slab at the reef bend, easing
        // into a thinner lip on the shoulder and in the pass.
        2.85 + 1.45 * exp(-sq((u - 35.) / 32.)) + 0.36 * sin(0.247 * u - 0.72 * clock)
    } else if ledge {
        1.48 - 0.29 * sin(0.31 * u - 0.87 * clock) - 0.14 * sin(0.79 * u + 0.47 * clock)
    } else {
        0.
    }
}
fn fade(x: f64) -> f64 {
    let x = x.clamp(0., 1.);
    x * x * x * (10. + x * (6. * x - 15.))
}
#[derive(Clone, Copy)]
pub struct Wave {
    pub(crate) site: i32,
    w: f64,
    rz: f64,
    bank: f64,
    bowl: f64,
    roll: f64,
    focus: f64,
    fade: f64,
    pub preview: bool,
    pub t: f64,
    pub travel: f64,
    pub pocket: f64,
    pub height: f64,
    pub head: f64,
    pub dev: f64,
}
// Render state only. Physics and predictive contact probes receive an
// independent Wave by value and never overwrite the renderer's clock.
static mut WAVE: Wave = Wave {
    site: 0,
    w: 0.,
    rz: 0.,
    bank: 0.,
    bowl: 0.,
    roll: 0.,
    focus: 0.,
    fade: 0.,
    preview: false,
    t: 0.,
    travel: 0.,
    pocket: 0.,
    height: 0.,
    head: 0.,
    dev: 0.,
};
#[no_mangle]
pub unsafe extern "C" fn spray_state(
    site: i32,
    w: f64,
    rz: f64,
    bank: f64,
    bowl: f64,
    roll: f64,
    focus: f64,
    fade: f64,
    preview: bool,
    t: f64,
    travel: f64,
    pocket: f64,
    height: f64,
    head: f64,
    dev: f64,
) {
    WAVE = Wave {
        site,
        w,
        rz,
        bank,
        bowl,
        roll,
        focus,
        fade,
        preview,
        t,
        travel,
        pocket,
        height,
        head,
        dev,
    };
}
// Index in breaks.js. Dimensions and profile coefficients come from JS.
const BLACK: i32 = 0;
const NAZ: i32 = 1;
const MAV: i32 = 2;
const WEDGE: i32 = 3;
pub(crate) const RETURN_SPEED: f64 = 4.5;
#[path = "shed.rs"]
mod shed;
pub(crate) fn reflected_seam(u: f64, t: f64) -> f64 {
    132. - u - RETURN_SPEED * t
}
const PIPE: i32 = 4;
const TAH: i32 = 5;
const SWAMI: i32 = 6;
const JAWS: i32 = 7;
// Once per site, approach.js sends the differential travel time,
// shoaling coefficient and extra fold width at fixed 3 m stations.
// A cubic B-spline keeps the heave acceleration continuous between them.
const N: usize = 241;
static mut BANK: [[[f64; 3]; N]; 8] = [[[0.; 3]; N]; 8];
#[no_mangle]
pub extern "C" fn approach_ptr(site: i32) -> usize {
    if !(0..8).contains(&site) {
        return 0;
    }
    if site == WEDGE {
        shed::reset();
    }
    unsafe { core::ptr::addr_of_mut!(BANK[site as usize]) as usize }
}
// The optional offshore boundary replaces the hand-shaped broad
// shoulder. Keep the nearshore ledges, saddle and fitted offshore peak.
static mut INCIDENT_MAV: bool = false;
#[no_mangle]
pub extern "C" fn mavericks_incident(enabled: bool) {
    unsafe {
        INCIDENT_MAV = enabled;
        // A new phase pair replaces the table even if the flag stays true.
        // Rim and curtain launch caches already follow the birth miss.
        crate::spray::reset_births(MAV);
    }
}
fn transect(site: i32, u: f64) -> (f64, f64, f64) {
    if !(0..8).contains(&site) || !(-357.0..357.0).contains(&u) {
        return (0., 1., 0.);
    }
    let field = unsafe { &*core::ptr::addr_of!(BANK[site as usize]) };
    interpolate(field, u)
}

fn interpolate(field: &[[f64; 3]; N], u: f64) -> (f64, f64, f64) {
    let v = (u + 360.) / 3.;
    let i = (v as usize).min(N - 3); // guard rounding at the last knot
    let f = v - i as f64;
    let a = (1. - f) * sq(1. - f) / 6.;
    let b = (4. - 6. * f * f + 3. * f * f * f) / 6.;
    let d = f * sq(f) / 6.;
    let c = 1. - a - b - d;
    let read = |k: usize| {
        field[i - 1][k] * a + field[i][k] * b + field[i + 1][k] * c + field[i + 2][k] * d
    };
    (read(0), read(1), read(2))
}
// Single peel history for JS, geometry and flight time queries. A group
// accelerates from rest. The later corrections represent local refraction.
#[no_mangle]
pub extern "C" fn swell_front(site: i32, t: f64) -> f64 {
    let offset = match site {
        JAWS => 2.62,
        MAV => 2.4,
        _ => 1.9,
    };
    let f = ((t - offset) / 3.2).clamp(0., 1.);
    let a = 3.2 * f * f * f * (1. - 0.5 * f) + (t - (offset + 3.2)).max(0.);
    match site {
        NAZ => 10. + 3.5 * sin(0.13 * t),
        BLACK => 9.65 * a + 0.54 * (1. - cos(1.24 * a)) + 3.7 * smooth((t - 3.) / 3.),
        SWAMI => 8.12 * a + 0.62 * (1. - cos(0.64 * a)),
        TAH => 11.68 * a + 6.4 * smooth((t - 2.) / 3.9) + 0.67 * (1. - cos(0.87 * a)),
        JAWS => 13.05 * a + 10. * smooth((t - 3.) / 4.4) - 5.7 * smooth((t - 9.) / 3.),
        MAV => {
            12.1 * a
                + 0.013 * sq(a)
                + 1.5 * (1. - cos(0.86 * a))
                + 7. * smooth((t - 2.8) / 4.6) * (1. - smooth((t - 8.) / 6.))
        }
        WEDGE => 11.8 * a + 0.015 * sq(a) + 0.85 * (1. - cos(1.42 * a)),
        _ => {
            12.46 * a
                + 0.012 * sq(a)
                + 0.52 * (1. - cos(a))
                + 11.2 * smooth((t - 1.85) / 4.) * (1. - smooth((t - 7.2) / 4.2))
        }
    }
}
#[no_mangle]
pub extern "C" fn swell_roll(site: i32, t: f64) -> f64 {
    let (start, span) = match site {
        NAZ => (-0.35, 8.6),
        BLACK => (1.25, 4.2),
        SWAMI => (1.6, 4.3),
        JAWS => (1.43, 6.4),
        MAV => (1.7, 4.9),
        WEDGE => (1.45, 4.85),
        _ => (1.1, 4.45),
    };
    smooth((t - start) / span)
}

// Set height at a wave-clock time. Spray and the simulated free
// surface use one envelope, independently of frame rate and observer.
#[no_mangle]
pub extern "C" fn swell_height(site: i32, t: f64, meters: f64, advance: f64) -> f64 {
    match site {
        // A broad incoming ridge shoals over a long run into the canyon.
        NAZ => 11.2 + (meters - 11.2) * fade((advance * t + 164.) / 230.),
        BLACK => meters - 0.42 + 0.47 * smooth(t / 3.4) + 0.16 * sin(t * 0.75),
        SWAMI => meters - 0.43 + 0.43 * smooth(t / 4.) + 0.16 * sin(t * 0.71),
        TAH => meters - 1.32 + 1.21 * smooth((t - 0.6) / 3.65) + 0.26 * sin(0.74 * t),
        JAWS => meters - 1.63 + 1.7 * smooth(t / 4.5) + 0.48 * sin(0.68 * t),
        MAV => meters - 1.2 + 1.22 * smooth(t / 3.6) + 0.36 * sin(t * 0.74),
        WEDGE => meters - 0.77 + 0.32 * sin(t * 0.83),
        _ => meters - 0.6 + 0.56 * smooth(t / 3.4) + 0.26 * sin(t * 0.55),
    }
}

// Age of the overturn at this station. Find when the crest tangent
// turned vertical, including acceleration of the peel and growth of
// the whole set. Bank and short corrugations are frozen during this
// small backward solve. Once landed, older release times are immaterial.
fn overhang_age(site: i32, t: f64, offset: f64, decay: f64, roll: f64, vertical: f64) -> f64 {
    let slope = |dt: f64| {
        roll * swell_roll(site, t - dt)
            - vertical * (1. + exp((offset - swell_front(site, t - dt)) / decay))
    };
    let (mut a, mut b) = (0., 2.8);
    let (mut va, mut vb) = (slope(a), slope(b));
    if va <= 0. {
        return 0.;
    }
    if vb >= 0. {
        return b;
    }
    for _ in 0..7 {
        let m = 0.5 * (a + b);
        let v = slope(m);
        if v > 0. {
            a = m;
            va = v
        } else {
            b = m;
            vb = v
        }
    }
    a + (b - a) * va / (va - vb)
}

fn focus_line(site: i32, focus: f64) -> f64 {
    if site == JAWS {
        focus + 6.
    } else {
        focus
    }
}
// Local complex interference determines the amplitude, coherence and timing
// of a focused incident group. Zero speed leaves the legacy boundary intact.
// Choose at startup, before the bed sampler uses approach_station.
static mut CANYON_SPEED: f64 = 0.;
#[no_mangle]
pub extern "C" fn canyon_incident(speed: f64) {
    unsafe { CANYON_SPEED = speed }
}
#[derive(Clone, Copy)]
struct Focus {
    delay: f64,
    level: f64,
    coherence: f64,
    speed: f64,
}
impl Focus {
    fn at(site: i32, u: f64) -> Option<Self> {
        if site != NAZ { return None; }
        let speed = unsafe { CANYON_SPEED };
        if speed <= 0. { return None; }
        let (delay, level, coherence) = if (-357.0..357.0).contains(&u) {
            interpolate(&crate::canyon::GROUP, u)
        } else {
            (0., 0., 0.)
        };
        Some(Self { delay, level, coherence, speed })
    }
}

fn spill(axial: f64, time: f64, lag_bed: f64, focus: Option<Focus>) -> (f64, f64, f64) {
    let radius = sqrt(sq(axial) + 169.) - 13.;
    let (crest, amplitude, delay) = if let Some(group) = focus {
        // Replace both lateral envelopes here. Multiplying by the old
        // Gaussian as well would narrow the focused peak a second time.
        (group.coherence, group.level, group.delay)
    } else {
        let overlap = exp(-sq((axial + 7. - 1.35 * time) / 44.));
        let strength = 0.68 * exp(-radius / 86.) + 0.32 * overlap;
        (strength, 0.38 + 0.62 * strength, 0.)
    };
    let age = time - lag_bed - delay - 3.8 - (sqrt(sq(axial) + 16.) - 4. - 0.08 * axial) / 5.4;
    let side = amplitude * (1. - fade((radius - 108.) / 164.));
    let energy = side * (1. - 0.87 * fade((age - 5.) / 17.)) * (1. - fade((time - 17.) / 15.));
    (age, crest, energy)
}

// Locate the undisturbed plunge/spill station in the *fixed bed* frame.
// The table we are about to build must not enter its own reference wave.
// Solve the nominal pitch envelope without local ledges, reflection or
// decay, so a feathery/non-overturning section still has a smooth anchor.
#[no_mangle]
pub extern "C" fn approach_station(
    site: i32,
    x: f64,
    c: f64,
    width: f64,
    vertical: f64,
    roll: f64,
    focus: f64,
    decay: f64,
) -> f64 {
    let group = Focus::at(site, x);
    let mut lo = 0.;
    // The spill has died out completely at 32 s. Plunging sites can
    // use the extrapolated front even past the end of the ride.
    let mut hi = if site == NAZ { 32. } else { 60. };
    for _ in 0..22 {
        let t = (lo + hi) * 0.5;
        let d = x + 10. - swell_front(site, t);
        let past = if site == NAZ {
            spill(d, t, 0., group).0 >= 0.
        } else {
            swell_roll(site, t) * roll
                >= vertical * (1. + exp((d - focus_line(site, focus)) / decay))
        };
        if past {
            hi = t;
        } else {
            lo = t;
        }
    }
    let t = (lo + hi) * 0.5;
    let local = t - group.map_or(0., |g| g.delay);
    let run = if site == NAZ {
        let (_, crest, energy) = spill(x + 10. - swell_front(site, t), t, 0., group);
        let (w, shape) = spill_shape(width, roll, swell_roll(site, local), crest, energy);
        w * (1. - shape)
    } else {
        width * (1. - vertical)
    };
    c * local - PI * run
}

fn spill_shape(w: f64, roll: f64, dev: f64, crest: f64, energy: f64) -> (f64, f64) {
    (
        w * (1. + 0.19 * (1. - crest)),
        dev * roll * (0.56 + 0.44 * crest) * (0.85 + 0.15 * energy),
    )
}

impl Wave {
    // Impact spray only needs the moving cross-shore origin at its landing
    // station. Keep the same phase and arithmetic as the full section.
    #[inline]
    pub(crate) fn trough(&self, x: f64) -> f64 {
        self.rz + self.shift(x, false, Focus::at(self.site, x + self.travel))
    }
    #[inline]
    fn shift(&self, x: f64, carrier: bool, group: Option<Focus>) -> f64 {
        let (u, d, clock, site) = (x + self.travel, x + self.pocket, self.t, self.site);
        0.22 * sin(u * 0.2 + clock * 0.74)
            + if carrier {
                0.
            } else {
                0.025 * sin(0.55 * u - clock * 0.42)
            }
            - if let Some(g) = group {
                // Z increases shoreward. A positive delay is farther out.
                g.speed * g.delay
            } else {
                0.12 * ((if site == NAZ { d.abs() } else { d }) - 14.).max(0.)
            }
    }

    // An adjacent carrier uses the same inertial stations and incident
    // envelope at a different arrival time. The primary wave is unchanged.
    pub(crate) fn sibling(self, dt: f64, speed: f64) -> Self {
        let t = self.t - 1. + dt;
        Self {
            t: t + 1.,
            pocket: 10. + self.travel - swell_front(self.site, t),
            height: swell_height(self.site, t, 2. * self.head, speed),
            dev: swell_roll(self.site, t),
            ..self
        }
    }

    pub(crate) fn secondary_peak(&self) -> Option<f64> {
        (self.site == WEDGE).then(|| reflected_seam(self.travel, self.t - 1.))
    }

    // Reconstruct a launch at its own time and X, independent of the
    // current geometry grid. Rendering never suppresses carrier chop.
    pub fn section(self, x: f64, filtered: bool) -> (Column, f64) {
        let (r, age, _, _) = self.evaluate(x, filtered, false);
        (r, age)
    }
    // Passive traced spray already supplies its own chart angle. It needs
    // the full profile at that angle, but never queries the advancing lip.
    pub(crate) fn spray_chart(self, x: f64, filtered: bool) -> (Column, f64) {
        let (r, age, _, _) = self.sample_chart::<false, false>(x, filtered, false);
        (r, age)
    }
    // All three consumers (moving constraint, hull pressure, rendering)
    // use these same shoaling, pitching and closing envelopes. Filtered
    // removes fine detail. Carrier omits only the short ripples used by
    // the heave pressure difference.
    fn evaluate(self, x: f64, filtered: bool, carrier: bool) -> (Column, f64, f64, f64) {
        self.section_at::<true>(x, filtered, carrier)
    }
    fn section_at<const TRACK: bool>(
        self, x: f64, filtered: bool, carrier: bool,
    ) -> (Column, f64, f64, f64) {
        self.sample_chart::<TRACK, true>(x, filtered, carrier)
    }
    fn sample_chart<const TRACK: bool, const LIP: bool>(
        self, x: f64, filtered: bool, carrier: bool,
    ) -> (Column, f64, f64, f64) {
        let Self {
            site,
            w,
            rz,
            bank,
            bowl,
            roll,
            focus,
            fade: decay,
            preview,
            t: clock,
            travel,
            pocket,
            height,
            head,
            dev,
        } = self;
        let d = x + pocket;
        let u = x + travel;
        let t = clock - 1.;
        let group = Focus::at(site, u);
        let (lag_bed, gain, spread) = transect(site, u);
        let decay = decay + spread;
        let peak = if filtered {
            d
        } else {
            d + 0.45 * sin(u * 0.29 + clock * 0.7) + if carrier { 0. } else { 0.05 * sin(u * 0.85) }
        };
        let chop = if filtered {
            0.5
        } else {
            0.5 + if carrier {
                0.
            } else {
                0.002 * sin(u * 0.42 + clock * 1.1)
            } + 0.022 * sin(u * 0.16 - clock * 0.6)
        };
        let mut h = height * gain;
        let mut width = w;
        let mut cross = 0.;
        let mut return_age = 0.;
        let mut strength = 1.;
        let mut broken = 0.;
        let (mut shape, mut breaking, mut arc, mut bowl_out);
        let mut age = 0.;
        let mut primary = 0.;
        let mut flight_age: f64 = 0.;
        // Shape controls are fitted artistic scales, not depth surveys.
        // Both the player and the mesh sample this same, world-fixed bank.
        let mut throw = 1.;
        let mut supply = head * gain;
        // The sea is measured up from the moving trough. Only open the
        // level difference as the approaching swell draws water off the
        // reef. Keep it common across X so the lagoon has no lateral seam.
        let draw = if site == TAH {
            if preview {
                3.
            } else {
                3. * fade((t + 5.2) / 8.8)
            }
        } else {
            0.
        };
        if site == NAZ {
            // Two refracted shoulders overlap above the canyon. The short
            // wave on top is weaker than the main swell. Keep a rounded
            // back and a spilling front rather than a lip with a cavity.
            let time = if preview { 5.9 } else { t };
            let axial = if preview { x + 4. } else { d };
            let (age_at, crest, energy) = spill(axial, time, lag_bed, group);
            let incident = if let Some(g) = group.filter(|_| !preview) {
                let local = time - g.delay;
                h = gain * swell_height(site, local, 2. * head, g.speed);
                swell_roll(site, local)
            } else {
                dev
            };
            age = age_at;
            // The legacy sweep emulates a crossing wave. The conditional
            // group already contains direct and scattered swell phases.
            let sweep = if group.is_some() {
                0.
            } else {
                0.55 * sin(0.057 * u - 0.54 * t) * sin(0.033 * u + 0.37 * t)
                    + 0.35 * (1. - cos(0.093 * u)) * sin(0.47 * t)
            };
            h = (1.1 + (h + sweep - 1.1) * energy) * chop;
            (width, shape) = spill_shape(w, roll, incident, crest, energy);
            breaking = smooth(age / 3.4) * smooth(energy * 3.6);
            arc = bank * width * (1. - shape);
            bowl_out = bowl * (1. - shape);
        } else {
            // Long approach followed by more localized shoaling over a
            // particular shelf. Times (s) and offshore height fractions
            // model a large day. The previous negative-x flank skipped
            // the rise and formed a fully grown isolated spike.
            let (span, offshore, shoulder, lag) = match site {
                BLACK => (7.0, 0.33, 38., 1.6),
                MAV => (11.0, 0.41, 52., 2.8),
                WEDGE => (4.8, 0.23, 27., 1.2),
                PIPE => (8.0, 0.35, 37., 1.8),
                TAH => (6.5, 0.35, 41., 1.4),
                SWAMI => (9.0, 0.39, 57., 2.4),
                JAWS => (12.0, 0.46, 67., 3.1),
                _ => (7., 0.32, 40., 1.3),
            };
            let flank = smooth((u + 6.) / shoulder);
            let shoal = if preview {
                1.
            } else {
                fade(1. + (t - lag_bed - lag * flank) / span)
            };
            // Wider, lower offshore wave. Front slope and depth evolve
            // together. Slow contraction, including at the back seam.
            let rise = offshore + (1. - offshore) * shoal;
            h *= rise;
            width *= 1. + 0.40 * (1. - rise);
            let ridge = |center: f64, radius: f64| exp(-sq((u - center) / radius));
            let mut pitch_gain = 1.;
            let mut local_bank = bank;
            let mut delay = 0.;
            let offset = match site {
                BLACK => {
                    // Two focused peaks separated by a lower saddle.
                    let south = ridge(7., 17.);
                    let north = ridge(77., 20.);
                    let gap = ridge(45., 19.);
                    let bar = south + 0.84 * north;
                    supply *= 0.97 + 0.08 * bar - 0.20 * gap;
                    h *= (0.97 + 0.08 * bar - 0.20 * gap) * (1. - 0.39 * smooth((d - 11.) / 41.));
                    width *= 1.06 + 0.13 * gap - 0.08 * bar;
                    pitch_gain = 0.89 + 0.11 * bar - 0.14 * gap;
                    delay = 0.34 * gap - 0.21 * bar;
                    throw = 0.83 + 0.16 * bar;
                    2.8 * bar - 2.2 * gap + 0.55 * sin(0.134 * u - 0.38 * t)
                }
                SWAMI => {
                    // Slower entry, then a steep inside ledge. The edge
                    // of the point opens into a deeper channel.
                    let ledge = ridge(99., 33.);
                    let channel = smooth((u - 131.) / 56.);
                    h *= (1. - 0.37 * smooth((d - 15.) / 50.))
                        * (1. - 0.13 * ridge(54., 22.) + 0.13 * ledge - 0.36 * channel);
                    width *= 1.14 - 0.19 * ledge + 0.20 * channel;
                    supply *= 1. - 0.13 * ridge(54., 22.) + 0.13 * ledge - 0.36 * channel;
                    pitch_gain = 0.79 + 0.27 * ledge - 0.37 * channel;
                    throw = 0.74 + 0.17 * ledge;
                    3.1 * ledge - 2. * ridge(54., 23.) - 5. * channel
                }
                TAH => {
                    // A curved pass rim. The lower face draws out under
                    // a dense projecting upper bench. Ease off in the pass.
                    let pass = smooth((u - 62.) / 44.);
                    let shelf = ridge(37., 32.);
                    // Carry the incoming bank beyond the peeling front. The pass
                    // bends and releases the shoulder gradually instead of
                    // pinching it into a cone beside the active column.
                    h *= (1. - 0.46 * smooth((d - 17.) / 53.)) * (1. + 0.065 * shelf - 0.19 * pass);
                    h += 0.24 * sin(0.116 * u - 0.38 * t);
                    width *= 1. + 0.19 * pass - 0.12 * shelf * shoal;
                    supply *= 1. + 0.065 * shelf - 0.19 * pass;
                    pitch_gain = 0.98 - 0.24 * pass;
                    throw = 1.12 + 0.12 * shelf - 0.25 * pass;
                    delay = 0.18 * sin(0.2 * u) + 0.34 * pass;
                    0.55 * sin(0.132 * u - 0.38 * t) + 4.4 * shelf - 5. * pass
                }
                JAWS => {
                    // Broad takeoff into a deep bowl. A short overhang
                    // runs into an increasingly open shoulder.
                    let bowl = ridge(55., 39.);
                    let channel = smooth((u - 95.) / 101.);
                    h *= (1. - 0.38 * smooth((d - 11.) / 58.))
                        * (0.92 + 0.13 * bowl - 0.42 * channel);
                    width *= 1.19 - 0.14 * bowl + 0.21 * channel;
                    supply *= 0.92 + 0.13 * bowl - 0.42 * channel;
                    pitch_gain = 0.92 + 0.10 * bowl - 0.20 * channel;
                    throw = 0.98 + 0.16 * bowl;
                    delay = 0.36 * channel - 0.20 * bowl;
                    4.0 * bowl - 6. * channel + 1.25 * sin(0.085 * u - 0.22 * t)
                }
                MAV => {
                    // Focus above the ridge, ease into a saddle, then
                    // stand up again over the next reef finger.
                    let ledge = ridge(25., 21.) + 0.78 * ridge(88., 20.);
                    let saddle = ridge(58., 15.);
                    let mut fade = 0.25 * smooth((u - 117.) / 62.);
                    if unsafe { INCIDENT_MAV } {
                        fade *= smooth((u.abs() - 180.) / 168.);
                    }
                    let head = 0.94 + 0.13 * ledge - 0.09 * saddle - fade;
                    h *= (1. - 0.51 * smooth((d - 9.) / 47.)) * head;
                    width *= 1.16 - 0.13 * ledge + 0.10 * saddle;
                    local_bank += 0.035 * ledge;
                    supply *= head;
                    pitch_gain = 0.91 + 0.09 * ledge - 0.11 * saddle;
                    throw = 0.92 + 0.19 * ledge;
                    delay = 0.19 * saddle - 0.22 * ledge;
                    3.7 * ledge - 2.7 * saddle + 0.85 * sin(0.113 * u - 0.47 * t)
                }
                WEDGE => {
                    // One oblique return from the jetty. The high spot,
                    // crest advance and opposing jet use the same phase.
                    let a = sin(0.123 * u - 0.93 * t);
                    let seam = reflected_seam(u, t);
                    let reflected = exp(-sq(seam / 17.5));
                    let b = cos(0.145 * seam);
                    let stack = reflected * (0.7 + 0.3 * b) * smooth((t - 1.8) / 3.);
                    h += rise * (0.52 * a + 0.35 * b) + 2.15 * stack;
                    h *= 1. - 0.49 * smooth((d - 18.) / 38.);
                    // The leading side of the reflected ridge tips over
                    // before its peak. Keep the water falling on the
                    // trailing side until the main front overtakes it.
                    // Use the overlap at arrival. The main front moving
                    // on cannot turn a past near-miss into a new impact.
                    let arrival = (132. - u) / RETURN_SPEED;
                    let separation = u + 10. - swell_front(WEDGE, arrival);
                    let reach = 1. - smooth((separation - 18.) / 38.);
                    let tilted = if seam < 0. {
                        smooth((t - 1.8) / 3.) * (1. - smooth(-seam / 17.5))
                    } else {
                        stack
                    };
                    cross = 0.92 * tilted * reach;
                    return_age = (9.4 - seam) / RETURN_SPEED;
                    width *= 1. + 0.06 * a - 0.14 * stack;
                    throw = 0.93; // stack sampled at material release
                    1.44 * b + 3.2 * stack
                }
                _ => {
                    h *= 1. - 0.48 * smooth((d - 20.) / 54.);
                    // Pipeline. A second-reef ridge feeds a short,
                    // round first-reef pit, fading into the shoulder.
                    let pit = ridge(29., 22.);
                    let end = smooth((u - 73.) / 49.);
                    width *= 1.07 - 0.08 * pit + 0.12 * end;
                    h *= 0.97 + 0.066 * pit - 0.22 * end;
                    supply *= 0.97 + 0.066 * pit - 0.22 * end;
                    pitch_gain = 0.938 + 0.052 * pit - 0.16 * end;
                    throw = 0.93 + 0.10 * pit;
                    1.7 * pit + 1.54 * sin(0.173 * u - 0.62 * t) + 0.68 * sin(0.085 * u + 0.24 * t)
                }
            };
            // Both sides of the group taper, even before breaking.
            let outside = smooth((-u - 4.) / (1.12 * shoulder));
            supply *= 1. - 0.66 * outside;
            h *= (1. - 0.66 * outside) * chop;
            let w = width;
            let bank = local_bank;
            let roll = roll * pitch_gain;
            // Advance up to the lip continuously. Start rolling over the
            // local focus, easing the compression farther up the shoulder.
            let phase = swell_front(site, t) - swell_front(site, t - lag_bed);
            let peak = peak - offset + phase;
            // On the outer ledge a high crest needs more lateral room
            // to fall. Start its bend upstream by the extra travel
            // during its longer free fall relative to a head-high slab.
            let focus = focus_line(site, focus);
            let front = (focus - peak) / decay;
            let growth = if preview {
                dev
            } else {
                swell_roll(site, t - lag_bed)
            };
            shape = growth * roll / (1. + exp(-front));
            breaking = smooth((growth - 0.46) / 0.54) * smooth((focus - peak) / focus);
            // Arrival of the overturning front. Two limits: the time
            // since the group steepened, and time since the peeling
            // front swept over this column. Distances/speeds are fitted,
            // in metres and seconds. Smooth the intersection of the two.
            let (onset, peel) = match site {
                BLACK => (3.90, 9.7),
                SWAMI => (4.40, 8.1),
                PIPE => (3.55, 12.8),
                TAH => (3.78, 11.7),
                MAV => (4.75, 12.1),
                JAWS => (5.32, 13.0),
                _ => (4.47, 11.8),
            };
            if LIP {
                // At the vertical tangent: roll * rz = (1-roll) * base.
                let base = w * (1. + bank);
                let vertical = base / (base + rz);
                let shoulder = if preview {
                    (focus - peak) / peel
                } else if shape <= vertical {
                    0.
                } else {
                    overhang_age(
                        site,
                        t - lag_bed,
                        peak - focus + swell_front(site, t - lag_bed),
                        decay,
                        roll,
                        vertical,
                    )
                };
                let group = if preview {
                    8.
                } else {
                    t - lag_bed - onset - delay - 0.035 * (sqrt(u * u + 16.) - 10.)
                };
                let blend = (0.38 - (group - shoulder).abs()).max(0.);
                flight_age = group.min(shoulder) - blend * blend / 1.52;
                // The Wedge has a second, opposing breaking front.
                if site == WEDGE {
                    primary = flight_age;
                    flight_age = flight_age.max(return_age.min(2.2) * smooth(cross / 0.66));
                }
            }
            // The outer reef finger feathers before the main ledge.
            if site == MAV {
                let front = (focus - peak) / focus;
                breaking *= 1. - 0.19 * smooth((1.20 - front) / 0.73);
            }
            shape += (roll - shape) * cross;
            breaking += (1. - breaking) * cross;
            arc = bank * w * (1. - shape);
            bowl_out = bowl * (1. - shape);
            // A finite distance of hollow wave after the jet arrives.
            // As the barrel closes, keep the setback of the crest, drop
            // the height and spread the remaining wave into a bore.
            let hollow = match site {
                TAH => 13.,
                PIPE => 11.,
                MAV => 8.,
                JAWS => 2.8,
                SWAMI => 3.,
                WEDGE => 6.,
                _ => 5.,
            };
            let lobe = 1.6 * sin(u * 0.16 + 0.38 * t) + 1.1 * sin(0.31 * u - 0.39 * t);
            broken = dev
                * fade(
                    (-d - phase + 0.6 * offset - hollow + lobe)
                        / if site == MAV {
                            25.
                        } else if site == JAWS {
                            29.
                        } else {
                            19.
                        },
                );
            let setback = w * (1. - shape);
            h *= 1. - 0.54 * broken;
            shape *= 1. - 0.98 * broken;
            width = (setback + (0.85 + 0.46 * setback) * broken + 0.002 * w) / (1. - shape + 0.002);
            arc *= 1. - 0.8 * broken;
            bowl_out *= 1. - 0.5 * broken;
            cross *= 1. - broken;
            breaking *= 1. - 0.97 * fade((broken - 0.45) / 0.55);
            // Timed attenuation across the shelf is a tuned envelope,
            // independent of the rider's position.
            if !preview {
                let end = match site {
                    JAWS => 22.,
                    SWAMI => 27.,
                    MAV => 18.,
                    BLACK => 16.,
                    _ => 14.,
                };
                strength = 1. - fade((t - end) / 14.);
                if strength < 1. {
                    h = 0.55 + (h - 0.55) * strength;
                    shape *= strength;
                    breaking *= strength;
                    arc *= strength;
                    bowl_out *= strength;
                    cross *= strength
                }
            }
        }
        // A finite group loses coherence laterally. Broaden and dissipate
        // the return bore behind the moving front. Otherwise an extruded
        // wall of spent foam extends all the way to the clipping plane.
        // These envelopes are prescribed, in metres along the wave.
        if site != NAZ {
            let spent = fade((-d - 35.) / 73.);
            let outside = fade((d - 74.) / 110.);
            let rest = spent + outside;
            let shelf_level = draw * strength;
            h = h + (0.28 + 0.5 * shelf_level - h) * rest;
            broken *= 1. - spent;
            shape *= 1. - rest;
            breaking *= 1. - rest;
            width += spent * (w - width + 1.5);
        }
        let ragged = if !LIP || filtered {
            0.
        } else {
            // Local arrival variations are measured in seconds. The old
            // angle jitter amplified a small ripple into a metre-long
            // spike on the faster falling sheets.
            (0.037 * sin(1.22 * u + 2.51 * clock)
                + 0.020 * sin(2.71 * u - 3.4 * clock)
                + 0.009 * sin(5.31 * u + 4.1 * clock))
                / sqrt(0.55 + h * 0.21)
        };
        // The root has to overhang before it can shed water. Its
        // opening varies continuously through the vertical tangent.
        let pitch = smooth((shape * rz - ((1. - shape) * width + arc)) / (0.085 * rz));
        // Teahupoʻo has a second shelf above a lower trough. Mavericks
        // and Jaws use lumpy slabs over a single ledge.
        let ledge = site == MAV || site == JAWS;
        let datum = draw * strength;
        let shelf = if site == TAH {
            dev * strength * (1. - broken) * (1. - 0.72 * smooth((d - 13.) / 31.))
        } else {
            0.
        };
        // This station's incident head and throw are properties of the bank,
        // independent of orientation, time or the current shape of the bore.
        // The air-side jet samples release-time fluctuations in sea.rs.
        let jet = throw * if site == TAH { 1.10 } else { 0.79 };
        let slab = slab_at(u, clock, site == TAH, ledge);
        let mut edge = PI;
        if LIP {
            // Free fall in the local crest frame. Flight time controls
            // BOTH projection and descent. Cap the supply a little beyond
            // landing and let the geometry solver stop it at the moving bed.
            let time_scale = crate::sea::jet_time(h.max(0.1));
            let scallop = 0.058 * sin(0.81 * u - 0.92 * t) + 0.025 * sin(1.64 * u + 0.62 * t);
            let flight =
                (flight_age + smooth(flight_age / 0.38) * (scallop + ragged)).max(0.) / time_scale;
            let end = 2.04 + 0.18 * cross;
            let active = smooth(breaking * 7.) * strength * (1. - smooth((broken - 0.46) / 0.42));
            edge = PI + pitch * active * flight.min(end);
            if TRACK && site == WEDGE && !preview && edge > PI && flight_age > primary {
                let main =
                    (primary + smooth(primary / 0.38) * (scallop + ragged)).max(0.) / time_scale;
                let tail = shed::age(self, u, t) / time_scale;
                edge = edge.min(PI + (pitch * active * main.min(end)).max(tail));
            }
        }
        // Vertical tangent used by the ride chart near a fold. Cache it
        // once per station, including historical spray launch stations.
        let back = (1. - shape) * width + arc - rz * shape;
        let lift = if site == NAZ { 0. } else {
            2.6 * (1. - smooth(back / (3.4 + 1.6 * shelf))) * exp(-sq(back / 3.5))
        };
        let shift = self.shift(x, carrier, group);
        (
            Column {
                x,
                u,
                d,
                h,
                rz,
                shape,
                width,
                arc,
                bowl: bowl_out,
                shelf,
                shift,
                datum,
                jet,
                supply,
                wedge: site == WEDGE,
                release_clock: t,
                edge,
                broken: strength * broken,
                breaking,
                slab,
                spill: site == NAZ,
                crown_tangent: lift,
            },
            age,
            strength,
            cross,
        )
    }
}
pub fn render_frame() -> Wave {
    unsafe { WAVE }
}
pub fn section(x: f64, filtered: bool) -> (Column, f64) {
    render_frame().section(x, filtered)
}

// A fixed, caller-read result row for synchronous JS probes. Its layout
// follows section() in shape.js. No borrow survives the exported call.
static mut PROBE: [f64; 22] = [0.; 22];
#[no_mangle]
pub extern "C" fn shape_probe() -> *const f64 {
    core::ptr::addr_of!(PROBE).cast()
}
#[no_mangle]
pub unsafe extern "C" fn shape_section(
    site: i32,
    w: f64,
    rz: f64,
    bank: f64,
    bowl: f64,
    roll: f64,
    focus: f64,
    fade: f64,
    preview: bool,
    t: f64,
    travel: f64,
    pocket: f64,
    height: f64,
    head: f64,
    dev: f64,
    x: f64,
    filtered: bool,
    carrier: bool,
) {
    let wave = Wave {
        site,
        w,
        rz,
        bank,
        bowl,
        roll,
        focus,
        fade,
        preview,
        t,
        travel,
        pocket,
        height,
        head,
        dev,
    };
    let (r, age, strength, cross) = wave.evaluate(x, filtered, carrier);
    PROBE = [
        r.u,
        x,
        r.d,
        strength,
        r.shape,
        r.breaking,
        r.datum,
        r.shelf,
        r.jet,
        r.broken,
        age,
        r.h,
        rz,
        r.edge,
        r.slab,
        cross,
        r.shift,
        r.width,
        r.bowl,
        r.arc,
        r.supply,
        t - 1.,
    ];
}
