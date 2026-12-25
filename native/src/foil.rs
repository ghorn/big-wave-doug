//! 360° engineering polars, coupled foil trim and hand wing.
//! Board frame +x forward, +y left, +z normal. SI, per unit total mass.
use crate::{
    atan2, cos, hypot,
    math::{smooth, v, V},
    sin,
};
use core::f64::consts::PI;
const RAD: f64 = PI / 180.;
type Output = [f64; 32];
static mut OUT: Output = [0.; 32];
#[no_mangle]
pub extern "C" fn foil_ptr() -> *mut f64 {
    core::ptr::addr_of_mut!(OUT).cast()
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
        let cd = self.cd * (1. + smooth(-cos(a)))
            + (1. - mix) * induced * (attached * attached)
            + mix * normal * sin(a);
        let cm =
            (1. - mix) * (if reverse { 0.5 * attached } else { self.cm }) - 0.25 * mix * normal;
        Polar {
            angle: a,
            cl,
            cd,
            cm,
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
) {
    let heel = 0.70 * smooth(speed / 4.);
    // Water supports a floating board across its beam. A flying board
    // instead banks relative to gravity. Resolve that bank into the
    // water frame before evaluating BOTH the mast and horizontal foils.
    let bank = stand * (edge * 0.78 * authority - heel * atan2(side, g))
        + smooth((keel + 0.07) / 0.24) * cross_slope.clamp(-0.62, 0.62);
    let shift = -0.10 * trim * stand;
    let (sn, cs) = (sin(bank), cos(bank));
    let depth = 0.85 * cs - keel;
    let mut f = Loads {
        sn,
        cs,
        ..Default::default()
    };
    let coverage = |span: f64, h: f64, wet: f64| {
        wet * 0.5 * (smooth((h - 0.5 * span * sn) / 0.16) + smooth((h + 0.5 * span * sn) / 0.16))
    };
    // A tip nearing the free surface loses pressure. Air drawn down on
    // a breach persists into the next few tenths of a second of immersion.
    let tip = depth - FRONT.span * 0.5 * sn.abs();
    let foil_wet = coverage(FRONT.span, depth, wet)
        * (0.70 + 0.30 * smooth(depth / (1.6 * FRONT.chord)))
        * (1. - 0.68 * air);
    let length = (depth / cs).clamp(0., 0.85);
    let ar = 2. * length / MAST.chord;
    // Re-evaluate section flow at the moving centre of pressure.
    let d = 0.85 - length * 0.5;
    // Each load is applied at r=(x, -d sin(bank), -d cos(bank)).
    // Use the same arm for local velocity and moments. Positive pitch
    // lifts the nose (rotation around -y). A pitching mast moves along
    // x too. Using pitch only in the rider servo omitted all three terms.
    // Bank remains quasi-static. No fictitious rates from the surface normal.
    let axial = |d: f64| speed + d * (omega * sn + pitch_rate * cs);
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
    f.apply(
        arm,
        d,
        -scale * (mast.cl * mv + mast.cd * mu),
        cs * fin,
        -sn * fin,
    );
    // Invert attached lift for the rider's incidence request. Actual
    // loads still come from the periodic polar, including stalls.
    let u = axial(0.85);
    // Transfer the original upright clearance goal (0.85 - 0.40)
    // to the shallow tip as the rider banks. Stop lowering the target
    // when the hull is already touching. Anticipate heave over the
    // low-frequency group delay of the trim servo, approximating the
    // gap rate by vertical flow at the front blade. Rider model only.
    let tip_arm = 0.85 * cs - 0.5 * FRONT.span * sn.abs();
    let height = (tip_arm - 0.45).max(0.) - keel - w * (18. / 115.);
    let request = (normal_weight - wing - tow - f.fz + 16. * (height - 0.13 * trim) - 5. * w)
        * (0.17 + 0.83 * stand);
    let (xf, xt, setting) = (shift + 0.02, shift - 0.755, 0.026);
    let flow = |x: f64| sn * (across + omega * x) + cs * vertical(x);
    let af = atan2(flow(xf), u);
    let aft_flow = flow(xt) + sn * tail_y + cs * tail_z;
    let aft_speed = u + tail_x;
    let at = atan2(aft_flow, aft_speed);
    let dynamic = k * (u.max(0.) * u.max(0.));
    let neutral = |load: f64| {
        ((load / dynamic.max(0.05) - a1 * FRONT.camber + a2 * setting) / (a1 + a2))
            .clamp(-0.115, 0.198)
    };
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
    let accel = (115. * (target - pitch) - 18. * pitch_rate).clamp(-5.5, 5.5)
        + unbalanced.clamp(-3., 3.) / 0.68;
    let ingress = smooth((0.055 - tip) / 0.12) * smooth(u / 3.);
    let air_rate = (ingress - air) * if ingress > air { 13. } else { 3.5 };
    let main = FRONT.at(neutral(g));
    let aft = TAIL.at(neutral(g) - setting);
    let lever = dynamic
        * (FRONT.area * (xf * main.cl - 0.85 * main.cd)
            + TAIL.area * (xt * aft.cl - 0.85 * aft.cd)
            - 0.85 * 0.00064)
        / g;
    let center = -0.299 + heel * (0.267 + lever - 0.06 * smooth((speed - 9.) / 5.));
    let mut blade = |sec: Section, x: f64, angle: f64, area: f64, u: f64, h: f64, depth: f64| {
        let mut p = sec.at(angle);
        // Effective extra drag at a lifting surface near the free surface.
        // Its strength and decay length are approximations for this rig.
        p.cd += 0.083 * p.cl * p.cl * crate::exp(-depth.max(0.) / sec.chord);

        let vel = hypot(u, h);
        let pressure = k * area * vel;
        let reaction = pressure * (p.cl * u - p.cd * h);
        f.apply(
            x,
            0.85,
            -pressure * (p.cl * h + p.cd * u),
            sn * reaction,
            cs * reaction,
        );
        drag_loss += pressure * vel * vel * p.cd;
        section_torque += pressure * vel * sec.chord * p.cm;
        p
    };
    let main = blade(
        FRONT,
        xf,
        pitch - af,
        FRONT.area * foil_wet,
        u,
        flow(xf),
        depth,
    );
    let tail_depth = depth + (xf - xt) * sin(pitch);
    let aft = blade(
        TAIL,
        xt,
        pitch - setting - at,
        TAIL.area * coverage(TAIL.span, tail_depth, tail_wet),
        aft_speed,
        aft_flow,
        tail_depth,
    );
    f.pitch += section_torque;
    for x in [shift - 0.11, shift - 0.65] {
        let y = across + omega * x;
        let w = vertical(x);
        let k = k * wet * smooth(depth / 0.1) * 0.5;
        drag_loss += k * (0.00064 * u * u * u.abs() + 0.035 * (y * y * y.abs() + w * w * w.abs()));
        f.apply(
            x,
            0.85,
            -k * 0.00064 * u * u.abs(),
            -k * 0.035 * y * y.abs(),
            -k * 0.035 * w * w.abs(),
        );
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
) {
    let out = unsafe { &mut *core::ptr::addr_of_mut!(OUT) };
    let vector = |i| V::load(out, i);
    let (velocity, nose, across, up) = (vector(0), vector(3), vector(6), vector(9));
    let air = v(wind * cos(angle), 0., wind * sin(angle)).plus(velocity, -1.);
    // Relative wind at the grip midpoint. Handle travel also sets
    // the rendered wrist targets. Leg extension raises both hands in
    // world vertical, separately from the signed arm work.
    let hand_air = air.plus(v(0., 1., 0.), -leg_rate * stand);
    let pull = nose
        .scale(grip_x)
        .plus(across, side * grip_side)
        .plus(up, grip_up)
        .scale(if flagged { 0. } else { rate * grip });
    let (wing, tack, speed) = if flagged {
        let speed = hand_air.len();
        (
            hand_air.scale(0.5 * 1.225 * 0.17 * stand * speed / kg),
            side,
            speed,
        )
    } else {
        let air = hand_air.plus(pull, 1.);
        let speed = air.len();
        let flow = air.scale(1. / speed.max(0.01));
        let transverse = (flow.dot(across) * side).max(0.);
        let drive = nose.plus(flow, -nose.dot(flow));
        let lift = drive.plus(up, 0.21 * transverse).unit();
        let lift = lift.plus(flow, -lift.dot(flow)).unit();
        // Tuned extra camber on the loaded arc and feathered recovery.
        let incidence = smooth((transverse - 0.035) / 0.38)
            * (sheet + 0.5 * grip * smooth(rate * grip / 2.25))
            * stand
            * (1. - 0.22 * smooth(-rate / 2.));
        let cl = 1.09 * incidence * smooth(transverse / 0.51);
        let cd = (0.022 + 0.11 * incidence + 0.082 * cl * cl) * stand;
        let pressure = 0.5 * 1.225 * 5.4 * speed * speed / kg;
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
    let wing = wing.plus(air, 0.5 * 1.225 * 0.38 * stand * air.len() / kg);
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
