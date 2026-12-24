//! World-space ragdoll constraint solver. The caller predicts the ballistic
//! position once when it samples local seabed planes and water loads. All
//! eight projection sweeps run here, with no per-link JS calls.
use crate::physics::{v, V};
use crate::{exp, sqrt};

impl V {
    #[inline]
    fn sub(self, b: Self) -> Self {
        v(self.x - b.x, self.y - b.y, self.z - b.z)
    }
    #[inline]
    fn cross(self, b: Self) -> Self {
        v(
            self.y * b.z - self.z * b.y,
            self.z * b.x - self.x * b.z,
            self.x * b.y - self.y * b.x,
        )
    }
    #[inline]
    fn unit(self) -> Self {
        let d = self.len();
        if d == 0. {
            self
        } else {
            self.scale(1. / d)
        }
    }
}

// Wire layout is f64 throughout. The largest rig has 15 points plus four
// optional free sockets, 115 links and 15 joint stops. Spare room is bounded.
#[repr(C)]
#[derive(Clone, Copy)]
struct Point {
    p: V,
    velocity: V,
    old: V,
    ground: V,
    n: V,
    mass: f64,
    w: f64,
    hit: f64,
}
#[repr(C)]
#[derive(Clone, Copy)]
struct Link {
    a: f64,
    b: f64,
    lo: f64,
    hi: f64,
}
#[repr(C)]
#[derive(Clone, Copy)]
struct Chain {
    root: f64,
    mid: f64,
    end: f64,
    side: f64,
    leg: f64,
    loose: f64,
}
#[repr(C)]
#[derive(Clone, Copy)]
struct Stop {
    lo: f64,
    hi: f64,
}
#[repr(C)]
struct Buffer {
    points: [Point; 20],
    links: [Link; 128],
    chains: [Chain; 4],
    stops: [Stop; 15],
    center: V,
    velocity: V,
    impact: f64,
}
// No references or enum tags, all fields are f64. A single viewer may
// interleave multiple dolls by restoring their constraints before each call.
static mut BUFFER: Buffer = unsafe { core::mem::zeroed() };
#[no_mangle]
pub extern "C" fn doll_ptr() -> *mut f64 {
    core::ptr::addr_of_mut!(BUFFER).cast()
}
#[no_mangle]
pub extern "C" fn doll_size() -> usize {
    core::mem::size_of::<Buffer>() / 8
}

#[inline]
fn project(p: &mut [Point], link: Link) {
    let a = link.a as usize;
    let b = link.b as usize;
    let delta = p[b].p.sub(p[a].p);
    let d = delta.len();
    if (d >= link.lo && d <= link.hi) || d < 1e-8 {
        return;
    }
    let s = (d - d.clamp(link.lo, link.hi)) / (d * (p[a].w + p[b].w));
    p[a].p = p[a].p.plus(delta, s * p[a].w);
    p[b].p = p[b].p.plus(delta, -s * p[b].w);
}

struct Joints<'a> {
    points: &'a mut [Point],
    stops: &'a mut [Stop],
    next: usize,
    scale: f64,
    init: bool,
    front: V,
    across: V,
}
impl Joints<'_> {
    // Joint limits include the actual animated pose at release. A crouched
    // knee must not inject an impulse into the first unconstrained frame.
    #[inline]
    fn limit(&mut self, a: usize, b: usize, dir: V, lo: f64, hi: f64) {
        let p = &mut self.points;
        let d = p[b].p.sub(p[a].p).dot(dir);
        let stop = &mut self.stops[self.next];
        self.next += 1;
        if self.init {
            stop.lo = (lo * self.scale).min(d);
            stop.hi = (hi * self.scale).max(d);
            return;
        }
        let s = (d - d.clamp(stop.lo, stop.hi)) / (p[a].w + p[b].w);
        p[a].p = p[a].p.plus(dir, s * p[a].w);
        p[b].p = p[b].p.plus(dir, -s * p[b].w);
    }
    // Bias knees away from hyperextension. Opposite endpoint reactions
    // distribute the correction so the impulse has zero net translation.
    fn hinge(&mut self, a: usize, b: usize, c: usize, side: f64) {
        let p = &mut self.points;
        let axis = p[c].p.sub(p[a].p);
        let span = axis.len();
        let stop = &mut self.stops[self.next];
        self.next += 1;
        if span < 0.1 * self.scale {
            return;
        }
        let axis = axis.scale(1. / span);
        let pole = self.front.plus(self.across, 0.46 * side);
        let pole = pole.plus(axis, -pole.dot(axis)).unit();
        let delta = p[b].p.sub(p[a].p);
        let along = (delta.dot(axis) / span).clamp(0.2, 0.8);
        let reach = delta.dot(pole);
        let radius = delta.plus(axis, -along * span).len();
        if self.init {
            stop.lo = (reach - 0.55 * radius).min(0.);
            return;
        }
        let low = 0.55 * radius + stop.lo;
        if reach >= low {
            return;
        }
        let w = p[b].w + p[a].w * ((1. - along) * (1. - along)) + p[c].w * (along * along);
        let impulse = (low - reach).min(0.004 * self.scale) / w;
        p[b].p = p[b].p.plus(pole, impulse * p[b].w);
        p[a].p = p[a].p.plus(pole, -(1. - along) * impulse * p[a].w);
        p[c].p = p[c].p.plus(pole, -along * impulse * p[c].w);
    }
}
fn joints(data: &mut Buffer, scale: f64, mirror: f64, left: usize, right: usize, init: bool) {
    let p = &mut data.points;
    // The first three points of each rig are the hip, chest and skull.
    let across = p[right].p.sub(p[left].p).unit();
    let up = p[left].p.add(p[right].p).scale(0.5).sub(p[0].p).unit();
    let front = across.cross(up).unit().scale(mirror);
    let mut j = Joints {
        points: p,
        stops: &mut data.stops,
        next: 0,
        scale,
        init,
        front,
        across,
    };
    for chain in &data.chains {
        let leg = chain.leg != 0.;
        if chain.loose != 0. {
            j.next += if leg { 5 } else { 2 };
            continue;
        }
        let a = chain.root as usize;
        let b = chain.mid as usize;
        let c = chain.end as usize;
        let s = chain.side;
        if leg {
            j.limit(a, b, up, -0.46, 0.20);
            j.limit(a, b, front, -0.28, 0.46);
            let (lo, hi) = if s > 0. {
                (-0.056, 0.41)
            } else {
                (-0.41, 0.056)
            };
            j.limit(a, b, across, lo, hi);
            j.limit(a, c, up, -0.89, 0.045);
            j.hinge(a, b, c, s);
        } else {
            let (lo, hi) = if s > 0. {
                (-0.15, 0.315)
            } else {
                (-0.315, 0.15)
            };
            j.limit(a, b, across, lo, hi);
            j.limit(a, b, front, -0.26, 0.315);
        }
    }
    j.limit(1, 2, front, -0.065, 0.115);
}
#[no_mangle]
pub extern "C" fn doll_init(scale: f64, mirror: f64, left: usize, right: usize) {
    let data = unsafe { &mut *core::ptr::addr_of_mut!(BUFFER) };
    data.stops.fill(Stop { lo: 0., hi: 0. });
    joints(data, scale, mirror, left, right, true);
}
fn centroid(p: &[Point], total: f64) -> (V, V) {
    let mut center = V::default();
    let mut velocity = V::default();
    for a in p {
        center = center.plus(a.p, a.mass / total);
        velocity = velocity.plus(a.velocity, a.mass / total);
    }
    (center, velocity)
}
fn energy(p: &[Point], velocity: V) -> f64 {
    let mut sum = 0.;
    for a in p {
        let d = a.velocity.sub(velocity);
        sum += a.mass * d.dot(d);
    }
    sum
}
#[no_mangle]
pub extern "C" fn doll_solve(
    dt: f64,
    scale: f64,
    mirror: f64,
    left: usize,
    right: usize,
    n: usize,
    count: usize,
    total: f64,
    previous: f64,
) -> u32 {
    let data = unsafe { &mut *core::ptr::addr_of_mut!(BUFFER) };
    let mut impact = previous * exp(-dt * 5.);
    let p = &data.points[..n];
    let free = energy(p, centroid(p, total).1);
    let mut contact = false;
    for _ in 0..8 {
        let p = &mut data.points[..n];
        for &link in &data.links[..count] {
            project(p, link);
        }
        joints(data, scale, mirror, left, right, false);
        for a in &mut data.points[..n] {
            if a.ground.y == f64::NEG_INFINITY {
                continue;
            }
            let pen = a.ground.sub(a.p).dot(a.n);
            if pen > 0. {
                contact = true;
                a.p = a.p.plus(a.n, pen);
                a.hit = a.hit.max(-a.velocity.dot(a.n));
            }
        }
    }
    let p = &mut data.points[..n];
    for a in &mut *p {
        // A fractional final step must not amplify the previous step's
        // residual projection error into an unbounded velocity correction.
        let delta = a.p.sub(a.old).plus(a.velocity, -dt);
        a.velocity = a.velocity.plus(delta, 1. / dt.max(0.006));
        if a.hit > 0. {
            impact = impact.max(((a.hit - 0.48) / 4.).clamp(0., 1.));
            let normal = a.velocity.dot(a.n);
            let outward = normal.clamp(0.17 * a.hit, 0.32 * a.hit);
            let tangent = a.velocity.plus(a.n, -normal);
            let friction = (1. - 0.39 * a.hit / (tangent.len() + 0.01)).max(0.);
            a.velocity = tangent.scale(friction).plus(a.n, outward);
        }
    }
    (data.center, data.velocity) = centroid(p, total);
    data.impact = impact;
    // Joint projection can redistribute relative energy but cannot add
    // energy in free fall. Bottom contact is already friction limited.
    if !contact {
        let projected = energy(p, data.velocity);
        if projected > free {
            let t = 1. - sqrt(free / projected);
            for a in p {
                a.velocity = a.velocity.plus(data.velocity.sub(a.velocity), t);
            }
        }
    }
    contact as u32
}
