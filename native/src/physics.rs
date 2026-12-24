//! Point mass and yaw. SI units, accelerations and moments per combined mass.
//! Water geometry and the interpolated hull table come from the caller.
//! Only the initial and midpoint samples enter a tick. All shared storage is
//! scratch, not the persistent state of a rider or a steering forecast.
use crate::{cos, hypot, pow, sin, sqrt};
const G: f64 = 9.81;
const RHO: f64 = 1025.;
const MASS: f64 = 88.;
const BODY: u32 = 1;
const BOOGIE: u32 = 2;
const LOUNGE: u32 = 3;
type Scratch = [f64; 80];
// Single-threaded wasm, no callbacks except pure Math imports. JS copies
// returned scalars before reusing these slots on the next evaluation.
static mut OUT: Scratch = [0.; 80];
#[no_mangle]
pub extern "C" fn physics_ptr() -> *mut f64 {
    core::ptr::addr_of_mut!(OUT).cast()
}

#[derive(Copy, Clone, Default)]
#[repr(C)]
pub(crate) struct V {
    pub(crate) x: f64,
    pub(crate) y: f64,
    pub(crate) z: f64,
}
pub(crate) fn v(x: f64, y: f64, z: f64) -> V {
    V { x, y, z }
}
impl V {
    #[inline]
    pub(crate) fn scale(self, k: f64) -> Self {
        v(self.x * k, self.y * k, self.z * k)
    }
    #[inline]
    pub(crate) fn add(self, b: Self) -> Self {
        v(self.x + b.x, self.y + b.y, self.z + b.z)
    }
    #[inline]
    pub(crate) fn plus(self, b: Self, k: f64) -> Self {
        self.add(b.scale(k))
    }
    #[inline]
    pub(crate) fn dot(self, b: Self) -> f64 {
        self.x * b.x + self.y * b.y + self.z * b.z
    }
    #[inline]
    pub(crate) fn len(self) -> f64 {
        sqrt(self.dot(self))
    }
    #[inline]
    fn store(self, out: &mut Scratch, i: usize) {
        out[i] = self.x;
        out[i + 1] = self.y;
        out[i + 2] = self.z;
    }
    #[inline]
    fn load(out: &Scratch, i: usize) -> Self {
        v(out[i], out[i + 1], out[i + 2])
    }
}
#[inline]
fn sq(x: f64) -> f64 {
    x * x
}
#[inline]
fn smooth(x: f64) -> f64 {
    let u = x.clamp(0., 1.);
    u * u * (3. - 2. * u)
}
#[inline]
fn inertia(len: f64) -> f64 {
    0.31 * len / 3.
}

#[derive(Default)]
struct Loads {
    rail: V,
    lateral: V,
    thrust: V,
    drag: V,
    grip: f64,
    fin: f64,
    plow: f64,
    skid: f64,
    tail: f64,
    edge: f64,
    twist: f64,
    pull: f64,
    moment: f64,
    side: f64,
    hull: f64,
    induced: f64,
    foam: f64,
    immersion: f64,
    limb: f64,
    tail_drag: f64,
}
struct Lift {
    required: f64,
    capacity: f64,
    ratio: f64,
    minimum: f64,
}
impl Lift {
    fn new(k: f64, speed: f64, load: f64, side: f64) -> Self {
        let required = hypot(load.max(0.), side);
        let capacity = k * sq(speed);
        Self {
            required,
            capacity,
            ratio: capacity / required.max(0.01),
            minimum: sqrt(required / k.max(0.001)),
        }
    }
    fn store(self, out: &mut Scratch) {
        out[34] = self.required;
        out[35] = self.capacity;
        out[36] = self.ratio;
        out[37] = self.minimum;
    }
}
// Dynamic pressure capacity projected onto the resultant lift direction.
fn capacity(len: f64, kg: f64, foam: f64, contact: f64) -> f64 {
    let area = 0.38 * pow(len / 2.3, 1.18);
    0.5 * RHO * area * 0.155 / kg * (1. - 0.77 * foam) * contact
}
#[no_mangle]
pub extern "C" fn physics_lift(
    speed: f64,
    len: f64,
    load: f64,
    side: f64,
    foam: f64,
    contact: f64,
    kg: f64,
) {
    let result = Lift::new(capacity(len, kg, foam, contact), speed, load, side);
    result.store(unsafe { &mut *core::ptr::addr_of_mut!(OUT) });
}
// Hand and leg area left exposed when the rider pauses between strokes.
fn trailing(wet: f64, effort: f64, k: f64) -> f64 {
    k * sq(wet) * smooth((wet - 2.35) / 1.15) * (1. - smooth(effort / 0.90))
}

// The force block, slots 0..38, is also consumed directly by physics_step.
// Inputs are scalar parameters to avoid creating array copies per sample.
#[no_mangle]
pub extern "C" fn physics_forces(
    mode: u32,
    prone: u32,
    legacy: u32,
    transfer: f64,
    len: f64,
    kg: f64,
    turn: f64,
    friction: f64,
    paddle: f64,
    stand: f64,
    edge: f64,
    trim: f64,
    effort: f64,
    stroke: f64,
    hand: f64,
    grab: f64,
    brake: f64,
    foam: f64,
    reserve: f64,
    freeboard: f64,
    buoyancy: f64,
    volume: f64,
    sheet: f64,
    load: f64,
    contact: f64,
    heading: f64,
    omega: f64,
    rx: f64,
    ry: f64,
    rz: f64,
    lx: f64,
    ly: f64,
    lz: f64,
    ux: f64,
    uy: f64,
    uz: f64,
) {
    let relative = v(rx, ry, rz);
    let line = v(lx, ly, lz);
    let up = v(ux, uy, uz);
    let along = relative.dot(line);
    let rise = relative.dot(up);
    let wet = relative.len();
    let (c, s) = (cos(heading), sin(heading));
    let nose = line.scale(c).plus(up, s);
    let across = up.scale(c).plus(line, -s);
    let slip = relative.dot(across);
    let forward = relative.dot(nose);
    let quality = (1. - 0.66 * foam) * contact;
    let gravity = v(0., -G, 0.);
    let prone = prone != 0;
    let mut b = Loads::default();
    let mut lift;
    if mode == 0 {
        // A loaded rail resists gravity across the path. Its grip falls off
        // as the forward stream slows. The lever arm transmits a yaw moment.
        let speed = forward.max(0.);
        let pressure = speed * speed * quality;
        let lateral = up.scale(along).plus(line, -rise).scale(1. / wet.max(0.001));
        b.grip = sq(pressure) / (sq(pressure) + 46. * 46.);
        let passive = -gravity.dot(lateral)
            * b.grip
            * (0.8 - 0.21 * rise * (along * along / (wet * wet + 0.1)));
        let limit = 0.35 * pressure * turn;
        let support = if prone {
            0.
        } else {
            stand * passive.clamp(-limit, limit)
        };
        let trim = trim * stand;
        let rear = (-trim).max(0.);
        let command = edge * (0.32 * pressure).min(20. * quality) * turn * (0.58 - 0.14 * trim)
            / 0.46
            * (1. + 0.22 * rear * pressure / (pressure + 170.));
        b.side = (support + stand * command).clamp(-limit, limit);
        // Lift perpendicular to the local velocity, including rotation.
        let fore = (0.055 - 0.002 * trim) * len;
        let cross = slip + fore * omega;
        let k = (b.side - support) / hypot(forward, cross).max(0.001);
        b.rail = lateral
            .scale(support)
            .plus(across, k * forward)
            .plus(nose, -k * cross);
        b.edge = fore * k * forward;
        let arm = (0.31 + 0.021 * trim) * len;
        b.tail = slip - arm * omega;
        let fin_pressure = pressure * (1. + 1.5 * sq(edge));
        let attached = sq(fin_pressure) / (sq(fin_pressure) + 85. * 85.);
        let bite = if prone {
            0.08
        } else {
            (0.12 + 0.95 * stand) * attached
        } * speed
            * pressure
            / (pressure + 20.)
            * quality;
        b.fin = -bite * b.tail / hypot(1., b.tail / 1.8);
        let aft = 0.11 * len;
        b.skid = slip - aft * omega;
        b.plow = if prone {
            0.
        } else {
            -0.075 * stand * b.skid.abs() * b.skid
        };
        b.lateral = across.scale(b.fin + b.plow);
        b.twist = -(0.22 + 0.02 * wet + if prone { 0.64 } else { 0. }) * omega;
        b.pull = if prone {
            hand * (0.48 + 0.62 * effort) * len / 3.
        } else {
            0.
        };
        b.moment = b.edge - arm * b.fin - aft * b.plow + b.twist + b.pull;
        let lift_speed = if prone {
            speed
        } else {
            hypot(speed, 0.85 * slip)
        };
        lift = Lift::new(
            capacity(len, kg, foam, contact),
            lift_speed,
            load,
            b.rail.add(b.lateral).len(),
        );
        let sweep = if legacy != 0 { f64::INFINITY } else { 1.55 };
        let pull = if prone {
            8.6 * paddle * effort * sq(sin(stroke)) / (1. + sq(speed / sweep))
        } else {
            0.
        };
        b.thrust = nose.scale(pull);
        // Rear pressure exposes a narrow strip of the tail to form drag.
        // Banking vents the high side. Wetted dimensions are tuning estimates.
        let rocker = 0.5 * (1. - trim);
        let glide = 0.0019 + 0.0041 * sq(rocker);
        let dry = reserve.min(1.) * smooth(freeboard / 0.043);
        let span = 0.34;
        let bank = 0.14 * edge.abs();
        let area = span * (0.0032 * sq(rear) - 0.5 * span * sin(bank)).max(0.);
        b.tail_drag = 0.5 * RHO / kg * area * pressure;
        let limbs = if prone && legacy == 0 {
            trailing(wet, effort, 0.095) * (1. - grab)
        } else {
            0.
        };
        let push = 0.42 * transfer * (1. - smooth((wet - 3.2) / 1.3)) * sq(wet);
        b.limb = friction * limbs + push;
        b.hull = b.tail_drag
            + b.limb
            + friction
                * ((glide + 0.161 * (1. - 0.34 * dry) * sq(1. - stand)) * sq(wet) + 0.026 * wet);
        lift.capacity *= 1. + 0.12 * trim;
        lift.ratio = lift.capacity / lift.required.max(0.01);
        lift.minimum /= sqrt(1. + 0.12 * trim);
        b.induced =
            ((0.09 + 0.13 * rocker) * sq(lift.capacity.min((load - buoyancy).max(0.))) * stand
                + (0.10 + 0.21 * sq(rear)) * sq(b.side))
                / (sq(wet) + 2.)
                + 0.022 * sq(slip);
        b.foam = (0.019 * foam + 0.036 * sq(foam)) * sq(wet);
        let fraction = volume * RHO / kg;
        b.immersion =
            stand * (0.026 * sq(fraction) + 0.75 * ((-freeboard).max(0.) + sheet)) * sq(wet);
        b.drag = relative.scale(-(b.hull + b.induced + b.foam + b.immersion) / wet.max(0.001));
    } else if mode == LOUNGE {
        let q = 0.5 * RHO / kg * quality;
        let speed = hypot(forward, slip);
        let pressure = q * sq(speed);
        b.grip = pressure / (pressure + 90.);
        let kick = quality * 4.4 * effort * (0.36 + 0.64 * sq(sin(stroke)))
            / (1. + sq(forward.max(0.) / 3.));
        let scull = quality * 0.77 * hand;
        // One free hand on the lounge. The submerged half-stroke catches
        // only when the blade is moving aft relative to the water. Assume
        // a feathered recovery and balancing leg kicks for straight travel.
        let pull = sin(stroke).max(0.);
        let sweep = 0.255 * 6.6 * sq(effort) * pull;
        let paddle = q * 0.018 * sq((sweep - forward.max(0.)).max(0.));
        b.thrust = nose.scale(kick + paddle).plus(across, scull);
        b.hull = q * (0.047 - 0.042 * b.grip) * sq(speed);
        b.limb = q * (0.002 + 0.074 * brake + 0.032 * (1. - effort)) * sq(speed);
        b.foam = 0.068 * foam * sq(speed);
        b.drag = nose
            .scale(forward)
            .plus(across, slip)
            .scale(-(b.hull + b.limb + b.foam) / speed.max(0.001));
        // Sculling and hand drag steer the raft. The longitudinal chambers
        // resist side flow at two stations with different local velocities.
        let arm = if hand > 0. {
            0.47
        } else if hand < 0. {
            -0.47
        } else {
            0.
        };
        let local = forward - omega * arm;
        let blade = -q * 0.003 * hand.abs() * hypot(local, slip);
        let station = 0.29 * len;
        let u = slip + station * omega;
        let v = slip - station * omega;
        let fore = -q * 0.011 * u * hypot(0.36 * forward, u);
        let aft = -q * 0.011 * v * hypot(0.36 * forward, v);
        b.lateral = nose
            .scale(blade * local)
            .plus(across, blade * slip)
            .plus(across, fore + aft);
        b.pull = 0.56 * scull;
        b.edge = -arm * blade * local + station * (fore - aft);
        b.twist = -(0.31 + 0.075 * speed + 0.063 * omega.abs()) * omega;
        b.moment = b.pull + b.edge + b.twist;
        b.side = scull + blade * slip + fore + aft;
        b.plow = blade * slip + fore + aft;
        b.skid = slip;
        lift = Lift::new(q * 0.031, speed, load, b.lateral.len());
    } else {
        // Bodyboard fins and body-surfing. An extended arm supplies lift
        // normal to the local stream, fins and the torso dissipate slip.
        let kid = mode == BOOGIE;
        let speed = forward.max(0.);
        let q = 0.5 * RHO / kg * quality;
        let pressure = q * sq(speed);
        b.grip = pressure / (pressure + 165.);
        let glide = (-trim).max(0.);
        let fore = if kid { 0.24 } else { 0.44 };
        let cross = slip + fore * omega;
        b.side =
            hand * if kid {
                0.009 * (1. + 0.28 * glide + 0.18 * grab)
            } else {
                0.023
            } * pressure;
        let k = b.side / hypot(forward, cross).max(0.01);
        b.rail = across.scale(k * forward).plus(nose, -k * cross);
        b.edge = fore * k * forward;
        let arm = if kid { 0.54 } else { 0.83 };
        b.tail = slip - arm * omega;
        b.fin = -q * if kid { 0.021 } else { 0.066 } * hypot(b.tail, 0.72 * speed) * b.tail;
        b.plow = -q * if kid { 0.036 } else { 0.087 } * slip.abs() * slip;
        b.lateral = across.scale(b.fin + b.plow);
        b.twist = -(0.55 + 0.11 * wet) * omega;
        b.pull = hand * 0.39 * effort;
        b.moment = b.edge - arm * b.fin + b.twist + b.pull;
        let kick = if kid { 2.9 } else { 3.4 };
        b.thrust = nose.scale(
            quality * kick * effort * (0.29 + 0.71 * sq(sin(stroke))) / (1. + sq(speed / 3.)),
        );
        let reach = if kid {
            0.
        } else {
            glide * smooth((wet - 3.3) / 1.1)
        };
        let exposed = (1. - smooth((wet - 5.8) / 2.5)) * (1. - reach) * (1. - 0.12 * grab);
        b.limb = trailing(wet, effort, if kid { 0.23 } else { 0.31 }) * exposed;
        let area = if kid {
            (0.010 - 0.0087 * b.grip) * (1. + 0.20 * glide - 0.1 * grab)
        } else {
            (0.042 - 0.036 * b.grip) * (1. - 0.27 * glide)
        };
        b.hull = b.limb + q * area * sq(wet);
        b.induced = 0.16 * sq(b.side) / (1. + sq(wet));
        b.foam = 0.07 * foam * sq(wet);
        b.drag = relative.scale(-(b.hull + b.induced + b.foam) / wet.max(0.001));
        b.skid = slip;
        lift = Lift::new(
            q * if kid { 0.175 * 0.147 } else { 0.32 * 0.113 },
            speed,
            load,
            b.rail.add(b.lateral).len(),
        );
    }
    let net = gravity.add(b.rail).add(b.lateral).add(b.thrust).add(b.drag);
    let out = unsafe { &mut *core::ptr::addr_of_mut!(OUT) };
    b.rail.store(out, 0);
    b.lateral.store(out, 3);
    b.thrust.store(out, 6);
    b.drag.store(out, 9);
    net.store(out, 12);
    out[15..34].copy_from_slice(&[
        wet,
        forward,
        slip,
        b.grip,
        b.fin,
        b.plow,
        b.skid,
        b.tail,
        b.edge,
        b.twist,
        b.pull,
        b.moment / inertia(len),
        b.side,
        b.hull,
        b.induced,
        b.foam,
        b.immersion,
        b.limb,
        b.tail_drag,
    ]);
    lift.store(out);
    out[38] = -rise;
}

// Waterline interpolation uses the mesh's displacement table. The same
// pressure law initializes the static draft and advances dynamic heave.
struct Support {
    buoyancy: f64,
    planing: f64,
    righting: f64,
}
impl Support {
    fn store(&self, out: &mut Scratch) {
        out[39] = self.buoyancy;
        out[40] = self.planing;
        out[41] = self.righting;
    }
}
fn pressure(
    mode: u32,
    kg: f64,
    foam: f64,
    stand: f64,
    depth: f64,
    deck: f64,
    volume: f64,
    patch: f64,
    moment: f64,
    water_g: f64,
    contact: f64,
    load: f64,
    capacity: f64,
    required: f64,
) -> Support {
    let over = (depth - deck).max(0.);
    // Body immersion is approximate. Two 1.35 litre cuffs on the boogie rider.
    let body = match mode {
        BODY => 0.,
        LOUNGE => (0.33 * over).min(0.066),
        BOOGIE => {
            (depth * 0.045 + 0.12 * over).min(0.021)
                + 0.0027 * ((depth - 0.073).max(0.) / 0.075).min(1.)
        }
        _ => {
            (kg / MASS) * (over * (0.42 - 0.39 * stand) + 0.069 * (over - 0.45).max(0.)).min(0.078)
        }
    };
    // The aerated surface layer fades into the clear hydrostatic column.
    let skin = 1. / (1. + sq((over - 0.08).max(0.) / 0.16));
    let scale =
        G * RHO / kg * contact * (1. - 0.55 * foam * skin) * (1. - skin + skin * water_g.max(0.));
    Support {
        buoyancy: scale * (volume + body),
        planing: capacity * patch * load / required.max(0.01),
        righting: scale * moment,
    }
}
#[no_mangle]
pub extern "C" fn physics_pressure(
    mode: u32,
    kg: f64,
    foam: f64,
    stand: f64,
    depth: f64,
    deck: f64,
    volume: f64,
    patch: f64,
    moment: f64,
    water_g: f64,
    contact: f64,
    load: f64,
    capacity: f64,
    required: f64,
) {
    let response = pressure(
        mode, kg, foam, stand, depth, deck, volume, patch, moment, water_g, contact, load,
        capacity, required,
    );
    response.store(unsafe { &mut *core::ptr::addr_of_mut!(OUT) });
}

// Consume the last hydrodynamic force block, plus the current wave sample
// and any independent foil/wing/rope loads. Pass 0 predicts the midpoint,
// pass 1 takes the entire step from the original p, v, yaw and yaw rate.
// Geometry projection is repeated on the predicted midpoint by the caller.
#[no_mangle]
pub extern "C" fn physics_step(
    finish: u32,
    dt: f64,
    mode: u32,
    kg: f64,
    len: f64,
    foam: f64,
    stand: f64,
    deck: f64,
    volume: f64,
    patch: f64,
    moment: f64,
    water_g: f64,
    contact: f64,
    load: f64,
    depth: f64,
    keel: f64,
    highest: f64,
    vn: f64,
    nx: f64,
    ny: f64,
    nz: f64,
    fx: f64,
    fy: f64,
    fz: f64,
    yaw_moment: f64,
    px: f64,
    py: f64,
    pz: f64,
    vx: f64,
    vy: f64,
    vz: f64,
    turn: f64,
    omega: f64,
    rate: f64,
) {
    let out = unsafe { &mut *core::ptr::addr_of_mut!(OUT) };
    let rail = V::load(out, 0);
    let lateral = V::load(out, 3);
    let thrust = V::load(out, 6);
    let drag = V::load(out, 9);
    let normal_axis = v(nx, ny, nz);
    let effective = load.max(G * 0.35);
    let required = hypot(effective, rail.add(lateral).len());
    let mut response = pressure(
        mode, kg, foam, stand, depth, deck, volume, patch, moment, water_g, contact, effective,
        out[35], required,
    );
    // Ventilation softens entry. The damper opposes normal velocity, but
    // water cannot pull a dry hull back down to the surface.
    response.planing *= depth / (0.012 + depth);
    let steady = response.buoyancy + response.planing;
    let damping = 2. * sqrt(steady / depth.max(0.012)) + 5. * vn.abs();
    let wet = highest > keel && contact > 0.;
    let normal = if wet {
        (steady - vn * damping).max(0.)
    } else {
        0.
    };
    let touch = if wet {
        smooth((highest - keel) / 0.004)
    } else {
        0.
    };
    let mut force = v(0., -G, 0.).plus(normal_axis, normal);
    if touch > 0. {
        force = force
            .plus(rail, touch)
            .plus(lateral, touch)
            .plus(thrust, touch)
            .plus(drag, touch);
    }
    force = force.add(v(fx, fy, fz));
    let alpha = touch * out[26] + yaw_moment / inertia(len);
    let p = v(px, py, pz);
    let initial = v(vx, vy, vz);
    let h = if finish != 0 { dt } else { 0.5 * dt };
    let velocity = initial.plus(force, h);
    let avg = if finish != 0 {
        initial.plus(velocity.plus(initial, -1.), 0.5)
    } else {
        velocity
    };
    let position = p.plus(avg, h);
    let angular = omega + h * alpha;
    response.store(out);
    out[42] = normal;
    out[43] = touch;
    force.store(out, 44);
    out[47] = alpha;
    position.store(out, 48);
    velocity.store(out, 51);
    avg.store(out, 54);
    out[57] = turn + h * rate;
    out[58] = angular;
    if finish != 0 {
        // Impulse work at mean velocity, including rotational work. Values are
        // per unit mass. Equipment work is split by its source in the caller.
        out[59] = normal * avg.dot(normal_axis) * dt;
        out[60] = touch * avg.dot(rail) * dt;
        out[61] = touch * avg.dot(lateral) * dt;
        out[62] = touch * avg.dot(thrust) * dt;
        out[63] = touch * avg.dot(drag) * dt;
        out[64] = inertia(len) * alpha * (0.5 * (omega + angular)) * dt;
        out[65] = keel + 0.5 * dt * vn;
        out[66] = (keel - highest).max(0.);
    }
}

// Roll recovery about the wet footprint. Ankle and leg parameters are
// game tuning. There is less control halfway through a pop-up.
#[no_mangle]
pub extern "C" fn physics_roll(
    dt: f64,
    rate: f64,
    error: f64,
    reserve: f64,
    freeboard: f64,
    restoring: f64,
    transfer: f64,
    load: f64,
    planing: f64,
    wet: f64,
    slip: f64,
    foam: f64,
    sheet: f64,
    plane: f64,
    foil: f64,
    side: f64,
    radius: f64,
    h: f64,
    inertia: f64,
) {
    let ankle = restoring * (4. * reserve).min(1.35) * (freeboard.max(0.) / 0.025).min(1.);
    let righting = restoring + (1. - transfer) * (ankle + 1.55 * load.min(planing));
    let deck = (-freeboard).max(0.);
    let cross = wet.min(slip.abs() + foam * wet);
    let legs = 0.75 * wet * (deck * cross + sheet * wet) * (h + 0.5 * (deck + sheet));
    let lever = 0.17 * transfer * (1. - ((plane + foil.max(0.) / G) / 0.8).min(1.));
    let upset = lever * load + (0.006 + 0.075 * foam) * load + 0.015 * side.abs() + legs;
    let rate = rate + dt * ((load * h - righting) * error + upset - 1.8 * rate) / inertia;
    let error = (error + dt * rate).max(0.);
    let out = unsafe { &mut *core::ptr::addr_of_mut!(OUT) };
    out[67] = if error == 0. { 0. } else { rate };
    out[68] = error;
    out[69] = (1. - h * error / radius).max(0.);
}

// Rider motion relative to the deck. A negative required deck reaction
// would pull the rider down. Stop applying that constraint immediately.
// This is a one-way normal model over the same board trajectory: the
// water solver does not acquire a second copy of the rider's weight.
#[no_mangle]
pub extern "C" fn deck_contact(
    dt: f64,
    normal_accel: f64,
    hand_accel: f64,
    board_share: f64,
    time: f64,
    gap: f64,
    speed: f64,
    flex: f64,
    flex_rate: f64,
) {
    let out = unsafe { &mut *core::ptr::addr_of_mut!(OUT) };
    // Both input accelerations are per combined mass. Weight acts on
    // both bodies. Only the rider receives hand and body air loads.
    let required = normal_accel - hand_accel / (1. - board_share);
    let negative = required < -1e-8;
    out[70] = required / G;
    out[71] = if negative { time + dt } else { 0. };
    let mut height = gap;
    let mut v = speed;
    let mut rate = flex_rate;
    if negative || height > 0. || v > 0. {
        // A loose hold during the grace period. The first 6 cm are
        // free, then reaching for the board resists further separation.
        // Effective stiffness and damping are illustrative. Only the
        // deck can stop inward motion. Contact absorbs closing speed.
        let reach = (height - 0.06).max(0.);
        let resistance = 30. * reach + 8. * v.max(0.) * smooth(reach / 0.09);
        let a = -required - resistance;
        height += dt * (v + 0.5 * dt * a);
        v += dt * a;
        if height <= 0. {
            height = 0.;
            rate += (-v).clamp(0., 3.6);
            v = 0.;
        }
    }
    // Critically damped knee compression on replant, without a
    // rebound impulse into the board or a second water impact.
    let decay = crate::exp(-13. * dt);
    let j = rate + 13. * flex;
    out[72] = height;
    out[73] = v;
    out[74] = (flex + dt * j) * decay;
    out[75] = (rate - dt * 13. * j) * decay;
}
