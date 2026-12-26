//! 360° engineering polars, coupled foil trim and hand wing.
//! Board frame +x forward, +y left, +z normal. SI, per unit total mass.
use crate::{
    atan2, cos, hypot,
    math::{smooth, v, V},
    sin, sqrt,
};
use core::f64::consts::PI;
const RAD: f64 = PI / 180.;

#[inline]
fn air_relaxation(tip: f64, forward: f64, air: f64) -> (f64, f64) {
    let target = smooth((0.055 - tip) / 0.12) * smooth(forward / 3.);
    (target - air, if target > air { 13. } else { 3.5 })
}
#[no_mangle]
pub extern "C" fn foil_air_rate(tip: f64, forward: f64, air: f64) -> f64 {
    let (delta, rate) = air_relaxation(tip, forward, air);
    delta * rate
}
#[no_mangle]
pub extern "C" fn foil_air_step(tip: f64, forward: f64, air: f64, dt: f64) -> f64 {
    let (delta, rate) = air_relaxation(tip, forward, air);
    air + delta * (1. - crate::exp(-rate * dt))
}
type Output = [f64; 32];
static mut OUT: Output = [0.; 32];
#[no_mangle]
pub extern "C" fn foil_ptr() -> *mut f64 {
    core::ptr::addr_of_mut!(OUT).cast()
}
// Optional observations of the existing force evaluations. Hydro has five
// consecutive 16-slot stations. Air and pitch use independent slots.
type Budget = [f64; 94];
static mut BUDGET: Budget = [0.; 94];
static mut INSPECT_BUDGET: bool = false;
#[no_mangle]
pub extern "C" fn foil_budget_ptr() -> *mut f64 {
    core::ptr::addr_of_mut!(BUDGET).cast()
}
#[no_mangle]
pub extern "C" fn foil_budget_enable(enabled: bool) {
    unsafe { INSPECT_BUDGET = enabled; }
}
#[inline(always)]
fn station_budget(index: usize, force: V, relative: V, x: f64, d: f64, losses: [f64; 7], couple: f64) {
    let result = unsafe { &mut *core::ptr::addr_of_mut!(BUDGET) };
    result[index..index+16].copy_from_slice(&[
        force.x, force.y, force.z, relative.x, relative.y, relative.z, x, d,
        losses[0], losses[1], losses[2], losses[3], losses[4], losses[5], losses[6], couple
    ]);
}
#[derive(Clone, Copy)]
struct Section {
    area: f64,
    span: f64,
    chord: f64,
    camber: f64,
    cd: f64,
    cm: f64,
    stall: f64,
}
const FRONT: Section = Section {
    area: 0.124,
    span: 0.95,
    chord: 0.149,
    camber: 0.035,
    cd: 0.011,
    cm: -0.032,
    stall: 11. * RAD,
};
const TAIL: Section = Section {
    area: 0.031,
    span: 0.43,
    chord: 0.083,
    camber: 0.,
    cd: 0.009,
    cm: 0.,
    stall: 12. * RAD,
};
const MAST: Section = Section {
    area: 0.0952,
    span: 0.85,
    chord: 0.112,
    camber: 0.,
    cd: 0.011,
    cm: 0.,
    stall: 11. * RAD,
};
#[derive(Default, Clone, Copy)]
struct Polar {
    angle: f64,
    cl: f64,
    cd: f64,
    cm: f64,
    profile: f64,
    induced: f64,
    separated: f64,
}
impl Polar {
    fn store(self, out: &mut Output, k: usize) {
        out[k..k + 4].copy_from_slice(&[self.angle, self.cl, self.cd, self.cm])
    }
}
impl Section {
    fn aspect(self) -> f64 {
        self.span * self.span / self.area
    }
    fn at(self, angle: f64) -> Polar {
        self.polar(angle, self.aspect())
    }
    // Finite-span lifting line near attached flow, separated plate at
    // large incidence. Quarter-chord convention even in reversed flow.
    fn polar(self, angle: f64, aspect: f64) -> Polar {
        let a = atan2(sin(angle), cos(angle));
        let reverse = a.abs() > PI * 0.5;
        let local = if reverse { a - a.signum() * PI } else { a };
        let ar = aspect.max(0.1);
        let slope = 2. * PI / (1. + 2. / (0.84 * ar));
        let attached = if reverse {
            slope * local * 0.55
        } else {
            slope * (local + self.camber)
        };
        let induced = 1. / (PI * 0.84 * ar);
        let stall = if reverse { 6. * RAD } else { self.stall };
        let mix = smooth((local.abs() - stall) / (if reverse { 11. } else { 14. } * RAD));
        let normal = (1.26 + 0.57 * ar / (ar + 3.)) * sin(a);
        let cl = attached * (1. - mix) + normal * cos(a) * mix;
        let profile = self.cd * (1. + smooth(-cos(a)));
        let induced = (1. - mix) * induced * (attached * attached);
        let separated = mix * normal * sin(a);
        let cd = profile + induced + separated;
        let cm =
            (1. - mix) * (if reverse { 0.5 * attached } else { self.cm }) - 0.25 * mix * normal;
        Polar {
            angle: a,
            cl,
            cd,
            cm,
            profile,
            induced,
            separated,
        }
    }
}
#[no_mangle]
pub extern "C" fn foil_shape(i: usize) {
    let s = [FRONT, TAIL, MAST][i];
    let out = unsafe { &mut *core::ptr::addr_of_mut!(OUT) };
    out[..7].copy_from_slice(&[s.area, s.span, s.chord, s.camber, s.cd, s.cm, s.stall]);
}
#[no_mangle]
pub extern "C" fn foil_polar(camber: f64, cd: f64, cm: f64, stall: f64, angle: f64, aspect: f64) {
    let sec = Section {
        camber,
        cd,
        cm,
        stall,
        ..FRONT
    };
    sec.polar(angle, aspect)
        .store(unsafe { &mut *core::ptr::addr_of_mut!(OUT) }, 0);
}
#[derive(Default)]
struct Loads {
    fx: f64,
    fy: f64,
    fz: f64,
    yaw: f64,
    roll: f64,
    pitch: f64,
    sn: f64,
    cs: f64,
}
impl Loads {
    fn apply(&mut self, x: f64, d: f64, fx: f64, fy: f64, fz: f64) {
        self.fx += fx;
        self.fy += fy;
        self.fz += fz;
        self.yaw += x * fy + d * self.sn * fx;
        self.roll += d * (self.cs * fy - self.sn * fz);
        self.pitch += x * fz + d * self.cs * fx;
    }
}
#[no_mangle]
pub extern "C" fn foil_hydro(
    k: f64,
    speed: f64,
    across: f64,
    w: f64,
    omega: f64,
    side: f64,
    edge: f64,
    trim: f64,
    stand: f64,
    keel: f64,
    wet: f64,
    normal_weight: f64,
    wing: f64,
    tow: f64,
    g: f64,
    authority: f64,
    a1: f64,
    a2: f64,
    pitch: f64,
    pitch_rate: f64,
    air: f64,
    unbalanced: f64,
    cross_slope: f64,
    leg_drive: f64,
    tail_x: f64,
    tail_y: f64,
    tail_z: f64,
    tail_wet: f64,
    mast_x: f64,
    mast_y: f64,
    mast_z: f64,
    mast_wet: f64,
    center_only: bool,
    heave_margin: f64,
) {
    hydro_loads(
        k, speed, across, w, omega, side, edge, trim, stand,
        keel, wet, normal_weight, wing, tow, g, authority, a1, a2,
        pitch, pitch_rate, air, unbalanced, cross_slope, leg_drive, tail_x, tail_y, tail_z,
        tail_wet, mast_x, mast_y, mast_z, mast_wet, center_only, heave_margin,
        FRONT, 0.85, 0.026, false,
    );
}
#[no_mangle]
pub extern "C" fn foil_hydro_custom(
    k: f64,
    speed: f64,
    across: f64,
    w: f64,
    omega: f64,
    side: f64,
    edge: f64,
    trim: f64,
    stand: f64,
    keel: f64,
    wet: f64,
    normal_weight: f64,
    wing: f64,
    tow: f64,
    g: f64,
    authority: f64,
    a1: f64,
    a2: f64,
    pitch: f64,
    pitch_rate: f64,
    air: f64,
    unbalanced: f64,
    cross_slope: f64,
    leg_drive: f64,
    tail_x: f64,
    tail_y: f64,
    tail_z: f64,
    tail_wet: f64,
    mast_x: f64,
    mast_y: f64,
    mast_z: f64,
    mast_wet: f64,
    center_only: bool,
    heave_margin: f64,
    front_area: f64,
    front_span: f64,
    front_chord: f64,
    mast_height: f64,
    setting: f64,
) {
    let front = Section {
        area: front_area,
        span: front_span,
        chord: front_chord,
        ..FRONT
    };
    hydro_loads(
        k, speed, across, w, omega, side, edge, trim, stand,
        keel, wet, normal_weight, wing, tow, g, authority, a1, a2,
        pitch, pitch_rate, air, unbalanced, cross_slope, leg_drive, tail_x, tail_y, tail_z,
        tail_wet, mast_x, mast_y, mast_z, mast_wet, center_only, heave_margin,
        front, mast_height, setting, false,
    );
}
#[no_mangle]
pub extern "C" fn foil_hydro_clear_span(
    k: f64,
    speed: f64,
    across: f64,
    w: f64,
    omega: f64,
    side: f64,
    edge: f64,
    trim: f64,
    stand: f64,
    keel: f64,
    wet: f64,
    normal_weight: f64,
    wing: f64,
    tow: f64,
    g: f64,
    authority: f64,
    a1: f64,
    a2: f64,
    pitch: f64,
    pitch_rate: f64,
    air: f64,
    unbalanced: f64,
    cross_slope: f64,
    leg_drive: f64,
    tail_x: f64,
    tail_y: f64,
    tail_z: f64,
    tail_wet: f64,
    mast_x: f64,
    mast_y: f64,
    mast_z: f64,
    mast_wet: f64,
    center_only: bool,
    heave_margin: f64,
    front_area: f64,
    front_span: f64,
    front_chord: f64,
    mast_height: f64,
    setting: f64,
) {
    let front = Section {
        area: front_area,
        span: front_span,
        chord: front_chord,
        ..FRONT
    };
    hydro_loads(
        k, speed, across, w, omega, side, edge, trim, stand,
        keel, wet, normal_weight, wing, tow, g, authority, a1, a2,
        pitch, pitch_rate, air, unbalanced, cross_slope, leg_drive, tail_x, tail_y, tail_z,
        tail_wet, mast_x, mast_y, mast_z, mast_wet, center_only, heave_margin,
        front, mast_height, setting, true,
    );
}
// Fraction of an ellipse on the wet side of an affine water plane,
// and its antiderivative. The ellipse describes the planform only.
fn ellipse_wet(x: f64) -> (f64, f64) {
    if x <= -1. {
        return (0., 0.);
    }
    if x >= 1. {
        return (1., x);
    }
    let y = sqrt((1. - x) * (1. + x));
    let area = (atan2(x, y) + 0.5 * PI + x * y) / PI;
    (area, x * area + 2. * y * y * y / (3. * PI))
}

// Equivalent elliptical planform, extruded over a representative
// section thickness. Integrate the normalized wet planform through
// successive slices of that envelope. No hydrodynamic coefficients.
fn clear_area(depth: f64, pitch: f64, sn: f64, cs: f64, span: f64, area: f64, thickness_ratio: f64) -> f64 {
    let chord = 4. * area / (PI * span);
    let r = 0.5 * hypot(span * sn, chord * sin(pitch));
    let t = 0.5 * chord * thickness_ratio * (cos(pitch) * cs).abs();
    if r == 0. && t == 0. {
        return if depth > 0. { 1. } else if depth < 0. { 0. } else { 0.5 };
    }
    if depth >= r + t {
        return 1.;
    }
    if depth <= -r - t {
        return 0.;
    }
    if r == 0. {
        return (0.5 + 0.5 * depth / t).clamp(0., 1.);
    }
    // The omitted symmetric thickness average is below numerical
    // significance here, even at the endpoint of the ellipse.
    if t <= r * 1e-6 {
        return ellipse_wet(depth / r).0;
    }
    let integral = ellipse_wet((depth + t) / r).1 - ellipse_wet((depth - t) / r).1;
    (0.5 * r * integral / t).clamp(0., 1.)
}

#[no_mangle]
pub extern "C" fn foil_clear_area(depth: f64, pitch: f64, bank: f64, span: f64, area: f64, thickness_ratio: f64) -> f64 {
    clear_area(depth, pitch, sin(bank), cos(bank), span, area, thickness_ratio)
}

#[inline(always)]
fn hydro_loads(
    k: f64,
    speed: f64,
    across: f64,
    w: f64,
    omega: f64,
    side: f64,
    edge: f64,
    trim: f64,
    stand: f64,
    keel: f64,
    wet: f64,
    normal_weight: f64,
    wing: f64,
    tow: f64,
    g: f64,
    authority: f64,
    a1: f64,
    a2: f64,
    pitch: f64,
    pitch_rate: f64,
    air: f64,
    unbalanced: f64,
    cross_slope: f64,
    leg_drive: f64,
    tail_x: f64,
    tail_y: f64,
    tail_z: f64,
    tail_wet: f64,
    mast_x: f64,
    mast_y: f64,
    mast_z: f64,
    mast_wet: f64,
    center_only: bool,
    heave_margin: f64,
    front: Section,
    mast_height: f64,
    setting: f64,
    clear_span: bool,
) {
    let inspect = unsafe { INSPECT_BUDGET };
    let heel = 0.70 * smooth(speed / 4.);
    // Water supports a floating board across its beam. A flying board
    // instead banks relative to gravity. Resolve that bank into the
    // water frame before evaluating BOTH the mast and horizontal foils.
    let bank = stand * (edge * 0.78 * authority - heel * atan2(side, g))
        + smooth((keel + 0.07) / 0.24) * cross_slope.clamp(-0.62, 0.62);
    let shift = -0.10 * trim * stand;
    let (sn, cs) = (sin(bank), cos(bank));
    // Use the same local tangent approximation as the flow probes.
    // Pitch changes immersion at the front, mast and tail independently.
    let station_depth = |x: f64| mast_height * cs - keel - x * sin(pitch);
    let (xf, xt) = (shift + 0.02, shift - 0.755);
    let axial = |d: f64| speed + d * (omega * sn + pitch_rate * cs);
    let u = axial(mast_height);
    let dynamic = k * (u.max(0.) * u.max(0.));
    let neutral = |load: f64| {
        ((load / dynamic.max(0.05) - a1 * front.camber + a2 * setting) / (a1 + a2))
            .clamp(-0.115, 0.198)
    };
    let main = front.at(neutral(g));
    let aft = TAIL.at(neutral(g) - setting);
    let lever = dynamic
        * (front.area * (xf * main.cl - mast_height * main.cd)
            + TAIL.area * (xt * aft.cl - mast_height * aft.cd)
            - mast_height * 0.00064)
        / g;
    let center = -0.299 + heel * (0.267 + lever - 0.06 * smooth((speed - 9.) / 5.));
    if center_only {
        // Pressure-arm prediction needs neither the mast load iteration
        // nor blade-force evaluation. Do not touch the force budget.
        let out = unsafe { &mut *core::ptr::addr_of_mut!(OUT) };
        out[3] = center;
        return;
    }
    let depth = station_depth(xf);
    let mut f = Loads {
        sn,
        cs,
        ..Default::default()
    };
    let coverage = |section: Section, h: f64, wet: f64| {
        if clear_span {
            // The artwork's foilBlade profile has a maximum thickness
            // of about 14% of chord. Keep its planar solver centerline.
            wet * clear_area(h, pitch, sn, cs, section.span, section.area, 0.14)
        } else {
            let span = section.span;
            wet * 0.5 * (smooth((h - 0.5 * span * sn) / 0.16) + smooth((h + 0.5 * span * sn) / 0.16))
        }
    };
    // A tip nearing the free surface loses pressure. Air drawn down on
    // a breach persists into the next few tenths of a second of immersion.
    let tip = depth - front.span * 0.5 * sn.abs();
    let foil_wet = coverage(front, depth, wet)
        * (0.70 + 0.30 * smooth(depth / (1.6 * front.chord)))
        * (1. - 0.68 * air);
    let length = (station_depth(shift - 0.299) / cs).clamp(0., mast_height);
    let ar = 2. * length / MAST.chord;
    // Re-evaluate section flow at the moving centre of pressure.
    let d = mast_height - length * 0.5;
    // Each load is applied at r=(x, -d sin(bank), -d cos(bank)).
    // Use the same arm for local velocity and moments. Positive pitch
    // lifts the nose (rotation around -y). A pitching mast moves along
    // x too. Using pitch only in the rider servo omitted all three terms.
    // Bank remains quasi-static. No fictitious rates from the surface normal.
    let vertical = |x: f64| w + pitch_rate * x;
    let mu = axial(d) + mast_x;
    let mut arm = shift - 0.299;
    let mut mv = 0.;
    let mut mast = Polar::default();
    for i in 0..3 {
        mv = cs * (across + mast_y + omega * arm) - sn * (vertical(arm) + mast_z);
        mast = MAST.polar(-atan2(mv, mu), ar);
        if i < 2 {
            let cn = mast.cl * cos(mast.angle) + mast.cd * sin(mast.angle);
            arm = shift - 0.299 + MAST.chord * mast.cm * cn / (cn * cn + 0.0001);
        }
    }
    let scale = k * (length * MAST.chord * mast_wet) * hypot(mu, mv);
    let fin = scale * (mast.cl * mu - mast.cd * mv);
    // Positive dissipated power per kg. Intrinsic section couples are
    // kept separate since a tilting blade can exchange work with the rider.
    let mut drag_loss = scale * mast.cd * (mu * mu + mv * mv);
    let mut section_torque = 0.;
    let mast_force = v(-scale * (mast.cl * mv + mast.cd * mu), cs * fin, -sn * fin);
    f.apply(arm, d, mast_force.x, mast_force.y, mast_force.z);
    if inspect {
        let power = scale * (mu * mu + mv * mv);
        station_budget(0, mast_force, v(mu, across + mast_y + omega * arm, vertical(arm) + mast_z),
            arm, d, [power*mast.profile, power*mast.induced, power*mast.separated, 0., 0., 0., 0.], 0.);
    }
    // Invert attached lift for the rider's incidence request. Actual
    // loads still come from the periodic polar, including stalls.
    // Aim for 2/3 exposed at the pitched mast mount. Leave extra
    // cover for the shallower tip through the roll, plus untracked
    // sea motion. End the rider correction at the original deep-water
    // stance (450 mm tip cover) so rough water can't command a dive.
    // This changes the request only. Depth, ventilation and stall are
    // still evaluated from the actual state, including on touchdown.
    let mount = (shift - 0.299) * sin(pitch);
    let goal = mast_height * cs * (2. / 3.) - mount;
    let tip_arm = mast_height * cs - 0.5 * front.span * sn.abs();
    let conservative = (tip_arm - 0.45).max(0.);
    let target = if heave_margin.is_finite() {
        // 160 mm is the model's full-immersion shoulder (see coverage).
        let clearance = tip_arm - xf * sin(pitch) - 0.16 - heave_margin;
        goal.min(clearance).max(conservative)
    } else {
        conservative
    };
    // Anticipate heave over the trim servo's low-frequency group delay.
    let height = target - keel - w * (18. / 115.);
    let request = (normal_weight - wing - tow - f.fz + 16. * (height - 0.13 * trim) - 5. * w)
        * (0.17 + 0.83 * stand);
    let flow = |x: f64| sn * (across + omega * x) + cs * vertical(x);
    let af = atan2(flow(xf), u);
    let aft_flow = flow(xt) + sn * tail_y + cs * tail_z;
    let aft_speed = u + tail_x;
    let at = atan2(aft_flow, aft_speed);
    // Inverse lift is a target for the rider, never the actual incidence.
    // The immersed hull resists pitching up. Pressure moves aft as the
    // board planes, freeing the nose. Pumping gives more drive during this
    // interval. Keep this dependence continuous through touchdown.
    let afloat = smooth((keel + 0.075) / 0.15);
    let freedom = afloat + (1. - afloat) * smooth(u / 5.);
    // Lead the finite-rate trim servo by at most ~7 degrees during
    // a stroke. This is an assisted rider technique, not a foil polar.
    let target =
        (neutral(request / cs) + 0.12 * leg_drive + 0.52 * af.clamp(-0.3, 0.3) * smooth(u / 3.))
            .clamp(-0.19, 0.215)
            * freedom;
    // Second order active trim. Tuned inertia per kg and limited effort.
    // Excess pitch moment left after exhausting stance travel acts on the
    // same axis. Neither feedback nor saturation directly sets lift.
    let servo = (115. * (target - pitch) - 18. * pitch_rate).clamp(-5.5, 5.5);
    let stance = unbalanced.clamp(-3., 3.) / 0.68;
    let accel = servo + stance;
    if inspect {
        // Ordered same-state ablation through the actual saturations.
        // The damping increment opposes the sampled angular velocity.
        let plain_target = (neutral(request / cs) + 0.52 * af.clamp(-0.3, 0.3) * smooth(u / 3.))
            .clamp(-0.19, 0.215) * freedom;
        let plain_trim = 115. * (plain_target - pitch);
        let trim = plain_trim.clamp(-5.5, 5.5);
        let damped = (plain_trim - 18. * pitch_rate).clamp(-5.5, 5.5);
        let diagnostics = unsafe { &mut *core::ptr::addr_of_mut!(BUDGET) };
        diagnostics[88..94].copy_from_slice(&[
            trim, damped - trim, servo - damped, stance, target, plain_target,
        ]);
    }
    let air_rate = foil_air_rate(tip, u, air);
    let mut blade = |index, sec: Section, x: f64, angle: f64, area: f64, u: f64, h: f64, depth: f64, lateral_delta, vertical_delta| {
        let mut p = sec.at(angle);
        // Effective extra drag at a lifting surface near the free surface.
        // Its strength and decay length are approximations for this rig.
        let surface = 0.083 * p.cl * p.cl * crate::exp(-depth.max(0.) / sec.chord);
        p.cd += surface;

        let vel = hypot(u, h);
        let pressure = k * area * vel;
        let reaction = pressure * (p.cl * u - p.cd * h);
        let force = v(-pressure * (p.cl * h + p.cd * u), sn * reaction, cs * reaction);
        f.apply(x, mast_height, force.x, force.y, force.z);
        drag_loss += pressure * vel * vel * p.cd;
        let couple = pressure * vel * sec.chord * p.cm;
        section_torque += couple;
        if inspect {
            let power = pressure * vel * vel;
            let relative = v(u, across + omega * x + lateral_delta, vertical(x) + vertical_delta);
            station_budget(index, force, relative, x, mast_height,
                [power*p.profile, power*p.induced, power*p.separated, power*surface, 0., 0., 0.], couple);
        }
        p
    };
    let main = blade(
        16, front,
        xf,
        pitch - af,
        front.area * foil_wet,
        u,
        flow(xf),
        depth, 0., 0.,
    );
    let tail_depth = station_depth(xt);
    let aft = blade(
        32, TAIL,
        xt,
        pitch - setting - at,
        TAIL.area * coverage(TAIL, tail_depth, tail_wet),
        aft_speed,
        aft_flow,
        tail_depth, tail_y, tail_z,
    );
    f.pitch += section_torque;
    for (i, x) in [shift - 0.11, shift - 0.65].into_iter().enumerate() {
        let y = across + omega * x;
        let w = vertical(x);
        let k = k * wet * smooth(depth / 0.1) * 0.5;
        drag_loss += k * (0.00064 * u * u * u.abs() + 0.035 * (y * y * y.abs() + w * w * w.abs()));
        let force = v(-k * 0.00064 * u * u.abs(), -k * 0.035 * y * y.abs(), -k * 0.035 * w * w.abs());
        f.apply(x, mast_height, force.x, force.y, force.z);
        if inspect {
            station_budget(48 + i*16, force, v(u, y, w), x, mast_height,
                [0., 0., 0., 0., -force.x*u, -force.y*y, -force.z*w], 0.);
        }
    }
    let out = unsafe { &mut *core::ptr::addr_of_mut!(OUT) };
    out[..12].copy_from_slice(&[
        f.fx, f.fy, f.fz, center, foil_wet, fin, bank, pitch, depth, f.yaw, f.roll, f.pitch,
    ]);
    main.store(out, 12);
    aft.store(out, 16);
    mast.store(out, 20);
    out[24] = atan2(across, speed);
    out[25] = accel;
    out[26] = air_rate;
    out[27..32].copy_from_slice(&[u, flow(xf), aft_flow, drag_loss, section_torque]);
}
// Rider control, advanced once per ride step, never by the force solver.
// Signed course resolves jibe vs tack even when apparent wind goes to
// zero or moves forward as the rider overtakes a swell. The time and
// reach estimates model a deliberate hand exchange, not measured data.
#[no_mangle]
pub extern "C" fn foil_transfer(
    dt: f64,
    course: f64,
    wind: f64,
    cross: f64,
    active: bool,
    flagged: bool,
    mut side: f64,
    mut confirm: f64,
    mut travel: f64,
    mut flag: f64,
    mut feet: f64,
    mut step: f64,
    mut wait: f64,
    settled: bool,
    prior_grip: f64,
) {
    let jibe = cos(course) >= 0.;
    let true_cross = -sin(course);
    let margin = if jibe { 0.19 } else { 0.125 };
    let dwell = if jibe { 0.235 } else { 0.16 };
    let advance = |x: f64, goal: f64, rate: f64| x + (goal - x).clamp(-dt * rate, dt * rate);
    // Ignore a short excursion or a leeway-induced apparent reversal.
    // Once well through, the rider can reach across even in a lull.
    let other = -true_cross * side;
    if active
        && wind > 0.1
        && other > margin
        && (-cross * side > (wind * 0.055).min(0.45) || other > 0.44)
    {
        confirm += dt;
        if confirm >= dwell {
            side = -side;
            confirm = 0.;
        }
    } else {
        confirm = 0.;
    }
    // Float the wing high before passing head to wind. A jibe can
    // carry pressure longer, until the rider runs out of apparent wind.
    let aligned = true_cross * side;
    let ready = smooth((aligned - 0.025) / if jibe { 0.32 } else { 0.52 });
    let target = side * (0.42 + 0.58 * ready);
    travel = advance(travel, target, if jibe { 1.32 } else { 1.43 });
    flag = advance(flag, if flagged { 1. } else { 0. }, 2.15);
    let grip = smooth((side * travel - 0.48) / 0.50) * smooth(1. - flag);
    // Contact can be lost quickly. Taking up slack and loading the
    // handle with bent arms takes time, even with Down already held.
    let grip = grip.min(prior_grip + dt * 2.25);
    // The rider can hold toeside through the exit. Start stepping
    // only after the wing is stable and the board has settled.
    if active && !flagged && grip > 0.90 && settled && step != side && feet == step {
        wait += dt;
        if wait >= 0.48 {
            step = side;
            wait = 0.;
        }
    } else {
        wait = 0.;
    }
    if active && !flagged {
        feet = advance(feet, step, 1.85);
    }
    let out = unsafe { &mut *core::ptr::addr_of_mut!(OUT) };
    out[..8].copy_from_slice(&[side, confirm, travel, flag, feet, step, wait, grip]);
}
// Projected drag area inherited from the standing wing model.
// Coefficient times area is an assumption, shared across equipment.
#[no_mangle]
pub extern "C" fn body_windage(speed: f64, stand: f64, kg: f64) -> f64 {
    body_resistance(speed, stand, kg, 0.38)
}

#[no_mangle]
pub extern "C" fn body_resistance(speed: f64, stand: f64, kg: f64, drag_area: f64) -> f64 {
    0.5 * 1.225 * drag_area * stand * speed / kg
}

#[no_mangle]
pub extern "C" fn foil_aero(
    angle: f64,
    wind: f64,
    kg: f64,
    stand: f64,
    flagged: bool,
    rate: f64,
    sheet: f64,
    side: f64,
    grip: f64,
    grip_x: f64,
    grip_side: f64,
    grip_up: f64,
    leg_rate: f64,
    yaw: f64,
    fore: f64,
    lateral: f64,
) {
    aero_loads(angle, wind, kg, stand, flagged, rate, sheet, side, grip, grip_x, grip_side, grip_up, leg_rate, yaw, fore, lateral, 5.4, 0.17, 0., 0., 0.);
}
#[no_mangle]
pub extern "C" fn foil_aero_custom(
    angle: f64,
    wind: f64,
    kg: f64,
    stand: f64,
    flagged: bool,
    rate: f64,
    sheet: f64,
    side: f64,
    grip: f64,
    grip_x: f64,
    grip_side: f64,
    grip_up: f64,
    leg_rate: f64,
    yaw: f64,
    fore: f64,
    lateral: f64,
    wing_area: f64,
) {
    aero_loads(angle, wind, kg, stand, flagged, rate, sheet, side, grip, grip_x, grip_side, grip_up, leg_rate, yaw, fore, lateral, wing_area, 0.17 * (wing_area / 5.4), 0., 0., 0.);
}
#[no_mangle]
pub extern "C" fn foil_aero_control(
    angle: f64,
    wind: f64,
    kg: f64,
    stand: f64,
    flagged: bool,
    rate: f64,
    sheet: f64,
    side: f64,
    grip: f64,
    grip_x: f64,
    grip_side: f64,
    grip_up: f64,
    leg_rate: f64,
    yaw: f64,
    fore: f64,
    lateral: f64,
    wing_area: f64,
    shift: f64,
    slide: f64,
    cant: f64,
) {
    aero_loads(angle, wind, kg, stand, flagged, rate, sheet, side, grip, grip_x, grip_side, grip_up, leg_rate, yaw, fore, lateral, wing_area, 0.17 * (wing_area / 5.4), shift, slide, cant);
}
#[inline(always)]
fn aero_loads(
    angle: f64,
    wind: f64,
    kg: f64,
    stand: f64,
    flagged: bool,
    rate: f64,
    sheet: f64,
    side: f64,
    grip: f64,
    grip_x: f64,
    grip_side: f64,
    grip_up: f64,
    leg_rate: f64,
    yaw: f64,
    fore: f64,
    lateral: f64,
    wing_area: f64,
    flag_area: f64,
    shift: f64,
    slide: f64,
    cant: f64,
) {
    let out = unsafe { &mut *core::ptr::addr_of_mut!(OUT) };
    let vector = |i| V::load(out, i);
    let (velocity, nose, across, up) = (vector(0), vector(3), vector(6), vector(9));
    let true_air = v(wind * cos(angle), 0., wind * sin(angle));
    let air = true_air.plus(velocity, -1.);
    // Yaw about deck normal moves the applied fore/lateral arm at
    // (-yaw*lateral, yaw*fore). Use the same arms as the moments.
    // Rider windage uses the stock fore arm with no lateral offset.
    let body_air = air.plus(across, -yaw * fore);
    // Shift the rig alone. The torso and its aerodynamic resistance
    // retain their own arm. The same extra arm appears in roll-up yaw work.
    let sail_air = body_air.plus(nose, yaw * lateral).plus(across, -yaw * shift);
    // Keep the signed grip slide and vertical leg stroke in sail flow.
    let hand_air = sail_air.plus(v(0., 1., 0.), -leg_rate * stand);
    let pull = nose
        .scale(grip_x)
        .plus(across, side * grip_side)
        .plus(up, grip_up)
        .scale(if flagged { 0. } else { rate * grip })
        // Pull is minus handle velocity. Advancing the wing therefore
        // increases headwind. Its signed work belongs in hand power.
        .plus(nose, -slide);
    let relative = hand_air.plus(pull, 1.);
    let (wing, tack, speed) = if flagged {
        let speed = relative.len();
        (
            relative.scale(0.5 * 1.225 * flag_area * stand * speed / kg),
            side,
            speed,
        )
    } else {
        let air = relative;
        let speed = air.len();
        let flow = air.scale(1. / speed.max(0.01));
        let transverse = (flow.dot(across) * side).max(0.);
        let drive = nose.plus(flow, -nose.dot(flow));
        let lift = drive.plus(up, 0.21 * transverse).unit();
        let lift = lift.plus(flow, -lift.dot(flow)).unit();
        // Tip the lift in the plane normal to apparent flow. This changes
        // support and drive without changing total lift or doing work in
        // the flow frame. Angle is relative to the assisted carry position.
        let lift = if cant != 0. && speed > 0.01 {
            let vertical = up.plus(flow, -up.dot(flow)).plus(lift, -up.dot(lift));
            if vertical.len() > 1e-6 && lift.len() > 0.99 {
                lift.scale(cos(cant)).plus(vertical.unit(), sin(cant))
            } else {
                lift
            }
        } else {
            lift
        };
        // Tuned extra camber on the loaded arc and feathered recovery.
        let incidence = smooth((transverse - 0.035) / 0.38)
            * (sheet + 0.5 * grip * smooth(rate * grip / 2.25))
            * stand
            * (1. - 0.22 * smooth(-rate / 2.));
        let cl = 1.09 * incidence * smooth(transverse / 0.51);
        let cd = (0.022 + 0.11 * incidence + 0.082 * cl * cl) * stand;
        let pressure = 0.5 * 1.225 * wing_area * speed * speed / kg;
        let held = pressure / hypot(1., pressure * hypot(cl, cd) / 5.25);
        (flow.scale(cd).plus(lift, cl).scale(held), side, speed)
    };
    // Hand work is distinct from the external work on the whole
    // rider-board system. Exclude body drag and retain recovery sign.
    let force = wing.scale(kg);
    out[5..9].copy_from_slice(&[force.x, force.y, force.z, force.dot(pull)]);
    // Diagnostic projection on the same stroke-relative air used
    // by the sail. Exclude the rider's separate aerodynamic resistance.
    out[9] = force.dot(hand_air.plus(pull, 1.)) / speed.max(1e-9);
    // Additional projected drag area of the standing rider. Include this
    // in apparent-wind work even when the hand wing is flagged.
    let combined = wing.plus(body_air, body_windage(body_air.len(), stand, kg));
    if unsafe { INSPECT_BUDGET } {
        let body = combined.plus(wing, -1.);
        let leg = v(0., leg_rate * stand, 0.);
        let result = unsafe { &mut *core::ptr::addr_of_mut!(BUDGET) };
        result[80..88].copy_from_slice(&[
            wing.dot(velocity), wing.dot(hand_air.plus(pull, 1.)),
            wing.dot(true_air), wing.dot(pull), wing.dot(leg),
            body.dot(velocity), body.dot(body_air), body.dot(true_air),
        ]);
    }
    let wing = combined;
    out[..5].copy_from_slice(&[wing.x, wing.y, wing.z, tack, speed]);
}
#[no_mangle]
pub extern "C" fn foil_balance(normal: f64, pitch: f64, roll: f64, z: f64, nose: f64, across: f64) {
    let x = (pitch + z * nose) / normal.max(1.);
    let y = (roll + z * across) / normal.max(1.);
    let fore = x.clamp(-0.41, 0.41);
    let lateral = y.clamp(-0.88, 0.88);
    let out = unsafe { &mut *core::ptr::addr_of_mut!(OUT) };
    out[..4].copy_from_slice(&[fore, lateral, (y - lateral) * normal, (x - fore) * normal]);
}
