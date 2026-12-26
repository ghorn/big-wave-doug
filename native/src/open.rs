// Directional wave trains. conditions.js computes the spectrum when the
// weather changes. Hull probes, the foil and the visible grid all sample it
// in world coordinates with the same phase order and moving current.
use crate::{cos, gate, hypot, pow, ripple, sin};
use core::ptr::{addr_of, addr_of_mut};

// Crissy uses six free trains followed by three bound sum interactions.
// Other locations use only their original five directional free trains.
const FREE: usize = 6;
const TERMS: usize = FREE + 3;
const HALF: usize = 57;
const N: usize = 2 * HALF + 1;
const LEN: usize = N * N;
type Spectrum = [[f64; 8]; TERMS];
static mut SPECTRUM: Spectrum = [[0.; 8]; TERMS];
static mut RESULT: [f64; 12] = [0.; 12];
static mut GATE: bool = false;
static mut REEF: bool = false;
static mut CURRENT: f64 = 0.;
static mut RIDGE: [f64; 7] = [0.; 7];
#[no_mangle]
pub extern "C" fn open_ridge(
    a: f64,
    kx: f64,
    kz: f64,
    start: f64,
    end: f64,
    depth: f64,
    rise: f64,
) {
    unsafe { RIDGE = [a, kx, kz, start, end, depth, rise] }
}
static mut ONSET: f64 = 0.23;
#[no_mangle]
pub extern "C" fn open_weather(onset: f64, gate: bool, start: f64, step: f64, current: f64, reef: bool) {
    unsafe {
        ONSET = onset;
        GATE = gate;
        crate::gate::gate_enable(false);
        ripple::open_ripple(0);
        REEF = reef;
        START = start;
        STEP = step;
        CURRENT = current;
        RIDGE = [0.; 7];
    }
}
// Dimensionless downward crest acceleration, relative to gravity.
// A tuned proxy for local whitecapping, not a plunging breaker.
#[inline(always)]
fn spill(acc: f64) -> f64 {
    let u = ((acc - unsafe { ONSET }) / 0.16).clamp(0., 1.);
    u * u * (3. - 2. * u)
}
// The four B-spline controls surrounding a sample are shared across all
// spectral components and the depth profile. C² fields keep the acceleration
// seen by heave continuous as a moving rider crosses a station boundary.
const STATIONS: usize = 257;
type Row = [f64; 4]; // normal phase integral, amplitudes A and B, depth
type Ray = [Row; STATIONS];
static mut RAYS: [Ray; TERMS] = [[[0.; 4]; STATIONS]; TERMS];
static mut START: f64 = 0.;
static mut STEP: f64 = 1.;
#[no_mangle]
pub extern "C" fn open_rays() -> usize {
    addr_of_mut!(RAYS) as usize
}
#[derive(Clone, Copy)]
struct Weights {
    j: usize,
    w: Row,
    d: Row,
    dd: Row,
    beyond: f64,
}
#[inline(always)]
fn weights(x: f64, z: f64) -> Weights {
    let (u, step) = unsafe { (if GATE { x } else { z } - START, STEP) };
    let j = (u / step).clamp(1., (STATIONS - 2) as f64);
    let n = (j as usize).min(STATIONS - 3);
    let s = j - n as f64;
    let q = 1. - s;
    let d = 1. / step;
    let dd = d * d;
    Weights {
        j: n - 1,
        w: [
            q * q * q / 6.,
            (4. - 6. * s * s + 3. * s * s * s) / 6.,
            (4. - 6. * q * q + 3. * q * q * q) / 6.,
            s * s * s / 6.,
        ],
        d: [
            -0.5 * q * q * d,
            (1.5 * s * s - 2. * s) * d,
            (2. * q - 1.5 * q * q) * d,
            0.5 * s * s * d,
        ],
        dd: [q * dd, (3. * s - 2.) * dd, (3. * q - 2.) * dd, s * dd],
        beyond: u - j * step,
    }
}
impl Weights {
    #[inline(always)]
    fn dot(&self, ray: &Ray, w: Row, col: usize) -> f64 {
        let i = self.j;
        w[0] * ray[i][col]
            + w[1] * ray[i + 1][col]
            + w[2] * ray[i + 2][col]
            + w[3] * ray[i + 3][col]
    }
    #[inline(always)]
    fn level(&self, ray: &Ray, col: usize) -> f64 {
        self.dot(ray, self.w, col)
    }
    #[inline(always)]
    fn normal_phase(&self, ray: &Ray) -> f64 {
        let tail = if self.beyond.abs() > 1e-9 {
            self.beyond * self.dot(ray, self.d, 0)
        } else {
            0.
        };
        self.level(ray, 0) + tail
    }
    #[inline(always)]
    fn phase(&self, ray: &Ray, c: &[f64; 8], tangent: f64, t: f64) -> f64 {
        self.normal_phase(ray) + tangent * if unsafe { GATE } { c[2] } else { c[1] }
            - c[6] * t + c[7]
    }
}
#[inline(always)]
fn ray(i: usize) -> &'static Ray {
    unsafe { &(*addr_of!(RAYS))[i] }
}

// A one-dimensional eikonal approximation sets the phase along the
// channel. Honour transverse changes in water column for orbital decay and
// no-penetration without inventing an independently drifting second phase.
static mut BED: [[f64; 5]; 4] = [[0.; 5]; 4];
#[no_mangle]
pub extern "C" fn open_bed() -> usize {
    addr_of_mut!(BED) as usize
}
static mut PRESIDIO_SHELF: [f64; 8] = [0.; 8];
#[no_mangle]
pub extern "C" fn open_presidio_shelf() -> usize {
    addr_of_mut!(PRESIDIO_SHELF) as usize
}
// Quintic shelf taper and its spatial derivative. The value, first and
// second derivatives join the flat inner and outer regions continuously.
fn shelf_window(distance: f64, flat: f64, extent: f64) -> (f64, f64) {
    let t = ((distance.abs() - flat) / (extent - flat)).clamp(0., 1.);
    let w = 1. - t * t * t * (10. + t * (6. * t - 15.));
    let derivative = -30. * t * t * (t - 1.) * (t - 1.) * distance.signum() / (extent - flat);
    (w, derivative)
}
fn column(x: f64, z: f64, f: Weights) -> (f64, f64, f64) {
    if !unsafe { GATE } {
        let [a, kx, kz, start, end, depth, rise] = unsafe { RIDGE };
        // The phase grid interpolates the mean depth. Enforce the bottom
        // condition on the analytic bed itself, including the bank slope.
        let (h, hz) = if end > start {
            let u = ((z - start) / (end - start)).clamp(0., 1.);
            (
                depth + rise * u * u * (3. - 2. * u),
                6. * rise * u * (1. - u) / (end - start),
            )
        } else {
            (f.level(ray(0), 3), f.dot(ray(0), f.d, 3))
        };
        if a == 0. {
            return (h, 0., hz);
        }
        let phase = kx * x + kz * z;
        let relief = a * sin(phase);
        let derivative = a * cos(phase);
        if unsafe { REEF } {
            let gain = h / 8.5;
            return (h + gain * relief, gain * derivative * kx,
                hz * (1. + relief / 8.5) + gain * derivative * kz);
        }
        return (h + relief, derivative * kx, hz + derivative * kz);
    }
    let (mut h, mut hx, mut hz) = (13., 0., 0.);
    for &[cx, cz, rx, rz, dh] in unsafe { &*addr_of!(BED) } {
        let sx = (x - cx) / rx;
        let sz = (z - cz) / rz;
        let delta = dh * crate::exp(-sx * sx - sz * sz);
        h += delta;
        hx -= 2. * sx * delta / rx;
        hz -= 2. * sz * delta / rz;
    }
    let [cx, cz, slope, flat_x, extent_x, flat_z, extent_z, dh] = unsafe { PRESIDIO_SHELF };
    if dh != 0. {
        let along = x - cx;
        let across = z - cz - slope * along;
        let (wx, dwx) = shelf_window(along, flat_x, extent_x);
        let (wz, dwz) = shelf_window(across, flat_z, extent_z);
        h += dh * wx * wz;
        hx += dh * (dwx * wz - slope * wx * dwz);
        hz += dh * wx * dwz;
    }
    (h, hx, hz)
}

#[no_mangle]
pub extern "C" fn open_primary(x: f64, z: f64) {
    let f = weights(x, z);
    let r = ray(0);
    let c = unsafe { &(*addr_of!(SPECTRUM))[0] };
    let gate = unsafe { GATE };
    let kn = f.dot(r, f.d, 0);
    let p = f.phase(r, c, if gate { z } else { x }, 0.);
    let (wind, _) = envelopes(x, z, 0., 0.);
    unsafe {
        RESULT[..6].copy_from_slice(&[
            f.level(r, 1) * wind.a,
            if gate { kn } else { c[1] },
            if gate { c[2] } else { kn },
            p,
            f.level(r, 3),
            column(x, z, f).0,
        ]);
    }
}
static mut GRID: Grid = Grid {
    coord: [0.; N],
    fade: [0.; LEN],
    pos: [[0.; 3]; LEN],
    slope: [[0.; 3]; LEN],
};
struct Grid {
    coord: [f32; N],
    fade: [f32; LEN],
    pos: [[f32; 3]; LEN],
    slope: [[f32; 3]; LEN],
}
#[no_mangle]
pub extern "C" fn open_spectrum() -> usize {
    addr_of_mut!(SPECTRUM) as usize
}
#[no_mangle]
pub extern "C" fn open_result() -> usize {
    addr_of_mut!(RESULT) as usize
}
#[no_mangle]
pub extern "C" fn open_positions() -> usize {
    unsafe { addr_of_mut!(GRID.pos) as usize }
}
#[no_mangle]
pub extern "C" fn open_slopes() -> usize {
    unsafe { addr_of_mut!(GRID.slope) as usize }
}

// Stationary shoaling envelopes, local coordinates from East Beach.
// Carry the gradients and second derivative along the moving board so
// heave cannot acquire a spurious impulse at a change in wave exposure.
// Fitted to the *locations* of shoals, not an inversion of tidal data.
#[derive(Clone, Copy)]
struct Gain {
    a: f64,
    x: f64,
    z: f64,
    d2: f64,
}
const ONE: Gain = Gain {
    a: 1.,
    x: 0.,
    z: 0.,
    d2: 0.,
};
impl Gain {
    #[inline(always)]
    fn add(&mut self, weight: f64, p: Gain) {
        self.a += weight * p.a;
        self.x += weight * p.x;
        self.z += weight * p.z;
        self.d2 += weight * p.d2;
    }
}
#[inline(always)]
fn envelopes(x: f64, z: f64, vx: f64, vz: f64) -> (Gain, Gain) {
    if !unsafe { GATE } {
        return (ONE, ONE);
    }
    let patch = |cx: f64, cz: f64, rx: f64, rz: f64| {
        let u = (x - cx) / rx;
        let v = (z - cz) / rz;
        let e = crate::exp(-u * u - v * v);
        let du = vx / rx;
        let dv = vz / rz;
        let r = u * du + v * dv;
        Gain {
            a: e,
            x: -2. * u * e / rx,
            z: -2. * v * e / rz,
            d2: e * (4. * r * r - 2. * (du * du + dv * dv)),
        }
    };
    let mut wind = ONE;
    let mut swell = patch(-3150., -1180., 1970., 1690.);
    // An exposed mid-channel, the shoal inside North Tower and the
    // Fort Point wedge on the southern shore. Shelter behind the island.
    wind.add(0.18, patch(-2340., -1180., 780., 1020.));
    wind.add(0.38, patch(-2230., -1840., 490., 255.));
    wind.add(0.52, patch(-2360., -395., 410., 185.));
    wind.add(-0.52, patch(2940., -1970., 370., 166.));
    // The field already accounts for shoaling at Fort Point.
    if !gate::enabled(){swell.add(0.5, patch(-2360., -395., 550., 185.));}
    (wind, swell)
}
#[inline(always)]
fn trains(terms: &Spectrum) -> &[[f64; 8]] {
    &terms[..if unsafe { GATE } { TERMS } else { 5 }]
}
#[inline(always)]
fn elevation(terms: &Spectrum, x: f64, z: f64, t: f64) -> (f64, f64) {
    let (mut y, mut acc) = (0., 0.);
    let (wind, swell) = envelopes(x, z, 0., 0.);
    let f = weights(x, z);
    let tangent = if unsafe { GATE } { z } else { x };
    let ripple = ripple::Row::at(z);
    let primary_gain = ripple.map_or(1., |row| 1. - row.blend.a);
    for (i, c) in trains(terms).iter().enumerate() {
        let r = ray(i);
        let a = if i == 5 { swell.a } else { wind.a };
        let phase=f.phase(r, c, tangent, t);
        let co=cos(phase);
        let co2=2.*co*co-1.;
        let mut u=f.level(r,1)*co;
        let mut v=f.level(r,2)*co2;
        if i==5 {
            if let Some(p)=gate::at::<false>(x,z,0.,0.){
                let si=sin(phase);
                u+=p.d[0]*co-p.d[1]*si;
                v+=p.d[2]*co2-p.d[3]*2.*si*co;
            }
        }
        let gain = if i == 0 { a * primary_gain } else { a };
        y += gain * (u + v);
        let sigma = if unsafe { GATE } {
            c[6] - unsafe { CURRENT } * f.dot(r, f.d, 0)
        } else {
            c[5]
        };
        acc += gain * (u + 4. * v) * (sigma * sigma / 9.81);
    }
    if let Some(row) = ripple {
        let (level, acceleration) = row.mesh(ripple::clock(t)).height(&ripple::Axis::new(x));
        y += level;
        acc += acceleration;
    }
    (y, acc)
}
// Diagnose an active crest from the same depth-limited train used
// by displacement. The visible and force samplers share this signal.
fn whitewater(acc: f64, y: f64, f: Weights) -> f64 {
    let offshore = spill(acc);
    if !unsafe { REEF } { return offshore; }
    let r = ray(0);
    let a = f.level(r, 1);
    let h = f.level(r, 3);
    let saturated = crate::math::smooth((a / h - 0.34) / 0.05);
    let crest = crate::math::smooth((y / a.max(0.01) - 0.48) / 0.48);
    offshore.max(saturated * crest)
}
#[no_mangle]
pub extern "C" fn open_height(x: f64, z: f64, t: f64) -> f64 {
    elevation(unsafe { &*addr_of!(SPECTRUM) }, x, z, t).0
}
#[no_mangle]
pub extern "C" fn open_sample(x: f64, z: f64, t: f64, vx: f64, vz: f64, current: f64) {
    let q = sample::<false>(x, z, t, vx, vz, current, 0., false);
    unsafe { RESULT[..8].copy_from_slice(&q) }
}
#[inline(always)]
fn sample<const SURFACE_ONLY: bool>(
    x: f64,
    z: f64,
    t: f64,
    vx: f64,
    vz: f64,
    current: f64,
    depth: f64,
    submerged: bool,
) -> [f64; 8] {
    let terms = unsafe { &*addr_of!(SPECTRUM) };
    let (wind, swell) = envelopes(x, z, vx, vz);
    let mut acc = 0.;
    let (mut y, mut dx, mut dz, mut dt, mut u, mut v, mut bias, mut orbital) =
        (0., 0., 0., 0., current, 0., 0., 0.);
    let f = weights(x, z);
    let gate = unsafe { GATE };
    let (tangent, speed) = if gate { (z, vx) } else { (x, vz) };
    let h = f.level(ray(0), 3);
    // Stretch surface-relative depths over the instantaneous wet column.
    let eta = if submerged {
        elevation(terms, x, z, t).0
    } else {
        0.
    };
    let (height, hx, hz) = if submerged {
        column(x, z, f)
    } else {
        (h, 0., 0.)
    };
    let wet = (1. - depth / (height + eta).max(0.01)).clamp(0., 1.);
    // Map transverse relief onto the propagation transect. Match physical
    // depth near the surface and the full reference depth at the bed.
    // An approximation away from the axis, without lateral refraction.
    let local = (1. - wet) * height;
    let d = h * local / (local + h * wet);
    let mut surface_u = current;
    let mut surface_v = 0.;
    let mut surface_w = 0.;
    let (mut windrow_x, mut windrow_z, mut primary_k) = (0., 0., 0.);
    let ripple_field = ripple::Row::at(z).map(|row| {
        let axis = ripple::Axis::new(x);
        let clock = ripple::clock(t);
        (row, axis, clock, row.surface(axis, clock, vx, vz))
    });
    let blend = ripple_field.map_or(ripple::Blend::default(), |field| field.0.blend);
    for (i, c) in trains(terms).iter().enumerate() {
        let r = ray(i);
        let g = if i == 0 && ripple_field.is_some() {
            Gain { a: 1. - blend.a, x: 0., z: -blend.dz, d2: -blend.dzz*vz*vz }
        } else if i == 5 { swell } else { wind };
        let p = f.phase(r, c, tangent, t);
        let (co, si) = (cos(p), sin(p));
        let (co2, si2) = (2. * co * co - 1., 2. * si * co);
        let kn = f.dot(r, f.d, 0);
        let (kx, kz) = if gate { (kn, c[2]) } else { (c[1], kn) };
        let w = c[6];
        let a = f.level(r, 1);
        let b = f.level(r, 2);
        let (da, db) = (f.dot(r, f.d, 1), f.dot(r, f.d, 2));
        if i==5 {
            if let Some(p)=gate::at::<true>(x,z,vx,vz){
                // Retain the complex amplitudes through interference zeros.
                let ar=a+p.d[0];
                let ai=p.d[1];
                let br=b+p.d[2];
                let bi=p.d[3];
                let first=ar*co-ai*si;
                let first_i=ar*si+ai*co;
                let second=br*co2-bi*si2;
                let second_i=br*si2+bi*co2;
                let level=first+second;
                let slope=first_i+2.*second_i;
                let curvature=first+4.*second;
                let sigma=w-current*kx;
                let real=|q:[f64;4]| q[0]*co-q[1]*si+q[2]*co2-q[3]*si2;
                let im=|q:[f64;4]| q[0]*si+q[1]*co+2.*(q[2]*si2+q[3]*co2);
                let ex=da*co+db*co2+real(p.x);
                let ez=real(p.z);
                let rel=kx*vx+kz*vz-w;
                let along=ex*vx+ez*vz-slope*rel;
                let cross=(da*si+2.*db*si2+im(p.x))*vx+im(p.z)*vz;
                let d2=(f.dot(r,f.dd,1)*co+f.dot(r,f.dd,2)*co2-slope*f.dot(r,f.dd,0))*vx*vx+
                    real(p.along)-2.*cross*rel-curvature*rel*rel;
                y+=g.a*level;
                dx+=g.x*level+g.a*(ex-slope*kx);
                dz+=g.z*level+g.a*(ez-slope*kz);
                if SURFACE_ONLY { continue; }
                dt+=g.a*slope*w;
                acc+=g.a*curvature*(sigma*sigma/9.81);
                bias+=g.d2*level+2.*(g.x*vx+g.z*vz)*along+g.a*d2;

                // Horizontal velocities from the gradient of each complex
                // potential, including transverse phase bending. The 1D
                // carrier's vertical decay gets a local depth correction.
                // The slow envelope and dispersion coefficients are frozen
                // over a wavelength in this mild-slope approximation.
                let depth2=(h+p.d[4]).max(0.1);
                let k=(crate::sqrt(kx*kx+kz*kz)+p.d[5]).max(0.001);
                let sd=depth2*local/(local+depth2*wet);
                let e=crate::exp(-2.*k*depth2);
                let fwd=if submerged{crate::exp(-k*sd)}else{1.};
                let rev=e/fwd;
                let inv=1./(1.-e);
                let tkh=(1.-e)/(1.+e);
                let m1=g.a*sigma*inv;
                let m2=m1*3.*e*(1.+tkh)*(1.+tkh)*(1.+tkh)/(3.-tkh*tkh);
                let flow=|dir:f64,q:[f64;4],f:f64,r:f64| {
                   (m1*(dir*first+q[0]*si+q[1]*co)*(f+r)
                   +m2*(dir*second+0.5*(q[2]*si2+q[3]*co2))*(f*f+r*r))/k
                };
                u+=flow(kx,p.x,fwd,rev);
                v+=flow(kz,p.z,fwd,rev);
                if submerged{
                    surface_u+=flow(kx,p.x,1.,e);
                    surface_v+=flow(kz,p.z,1.,e);
                    surface_w+=g.a*sigma*first_i+m2*second_i*(1.-e*e);
                    orbital+=m1*first_i*(fwd-rev)+m2*second_i*(fwd*fwd-rev*rev);
                }
                continue;
            }
        }
        let normal = da * co + db * co2;
        let level = a * co + b * co2;
        let slope = a * si + 2. * b * si2;
        let curvature = a * co + 4. * b * co2;
        y += g.a * level;
        let sigma = w - current * kx;
        acc += g.a * curvature * (sigma * sigma / 9.81);
        dx += g.x * level + g.a * ((if gate { normal } else { 0. }) - slope * kx);
        dz += g.z * level + g.a * ((if gate { 0. } else { normal }) - slope * kz);
        if SURFACE_ONLY { continue; }
        dt += g.a * slope * w;
        let relative = kx * vx + kz * vz - w;
        let along = normal * speed - slope * relative;
        let curvature_along = (f.dot(r, f.dd, 1) * co + f.dot(r, f.dd, 2) * co2
            - slope * f.dot(r, f.dd, 0))
            * speed
            * speed
            - 2. * (da * si + 2. * db * si2) * speed * relative
            - curvature * relative * relative;
        bias += g.d2 * level + 2. * (g.x * vx + g.z * vz) * along + g.a * curvature_along;

        // In the parallel deep-water limit the bound sum potential vanishes.
        // Their contribution to the surface kinematics is enforced below.
        if i >= FREE {
            continue;
        }
        // Airy horizontal and vertical orbit factors, evaluated as decaying
        // exponentials for both deep and shallow limits. The second-order
        // surface harmonic does not by itself describe the flow at depth.
        let k = crate::sqrt(kx * kx + kz * kz);

        let (nx, nz) = (kx / k, kz / k);
        if i == 0 {
            // The whitecap slip remains a tuned fraction of the local
            // phase velocity. It follows the refracted primary direction.
            primary_k = k;
            windrow_x = 0.14 * sigma * nx / k;
            windrow_z = 0.14 * sigma * nz / k;
        }
        let e = crate::exp(-2. * k * h);
        let fwd = if submerged { crate::exp(-k * d) } else { 1. };
        let rev = e / fwd;
        let inv = 1. / (1. - e);
        let scale = g.a * sigma;
        let first = a * scale;
        // Stokes II potential, reduced by the same proportion as the
        // bound harmonic when approaching the truncation limit.
        let tkh = (1. - e) / (1. + e);
        let second =
            scale * b * 3. * e * (1. + tkh) * (1. + tkh) * (1. + tkh) * inv / (3. - tkh * tkh);
        let fluid = first * co * (fwd + rev) * inv + second * co2 * (fwd * fwd + rev * rev);
        u += fluid * nx;
        v += fluid * nz;
        if submerged {
            let surf = first * co * (1. + e) * inv + second * co2 * (1. + e * e);
            surface_u += surf * nx;
            surface_v += surf * nz;
            surface_w += first * si + second * si2 * (1. - e * e);
            orbital += first * si * (fwd - rev) * inv + second * si2 * (fwd * fwd - rev * rev);
        }
        if i == 0 && blend.dz != 0. {
            // The Z splice acts on potential. Its derivative includes
            // the old primary's potential as well as the new one.
            let one = sigma*a*inv*si/k;
            let two = sigma*b*3.*e*(1.+tkh)*(1.+tkh)*(1.+tkh)*inv/(3.-tkh*tkh)*si2/(2.*k);
            v -= blend.dz*(one*(fwd+rev)+two*(fwd*fwd+rev*rev));
            if submerged {
                surface_v -= blend.dz*(one*(1.+e)+two*(1.+e*e));
            }
        }
    }
    let mut bed_w = 0.;
    if let Some((row, axis, clock, field)) = ripple_field {
        y += field.height;
        dx += field.dx;
        dz += field.dz;
        dt += field.dt;
        bias += field.bias;
        acc += field.acc;
        if submerged {
            // Evaluate the finite-depth potential in the physical
            // column, then reconcile free-surface and bed kinematics.
            if local == 0. {
                u += field.u;
                v += field.v;
                orbital += field.w;
            } else {
                let fluid = row.interior(axis, clock, z, local, height);
                u += fluid.u;
                v += fluid.v;
                orbital += fluid.w;
                bed_w = fluid.bed_w;
            }
            surface_u += field.u;
            surface_v += field.v;
            surface_w += field.w;
        } else {
            u += field.u;
            v += field.v;
        }
    }
    if SURFACE_ONLY { return [y, dx, dz, 0., 0., 0., 0., 0.]; }
    let cap = whitewater(acc, y, f);
    let white = cap
        * if submerged {
            crate::exp(-depth / 0.25) * wet
        } else {
            1.
        };
    u += windrow_x * white;
    v += windrow_z * white;
    if submerged {
        // Reconcile the superposed field with the actual moving surface
        // and the gently sloping propagation bed, including mean current.
        surface_u += windrow_x * cap;
        surface_v += windrow_z * cap;
        let residual = dt + surface_u * dx + surface_v * dz - surface_w;
        let bed = -hx * u - hz * v - bed_w;
        orbital += residual * wet * crate::exp(-d * primary_k) + (1. - wet) * bed;
    }
    [
        y,
        dx,
        dz,
        if submerged { orbital } else { dt },
        u,
        v,
        bias,
        white,
    ]
}
// Batched tube queries need only the exact geometric surface used in
// open_sample. Preserve its sums and gradients through the optional
// coherent Gate field and ripple splice, without computing orbital flow.
const CONTACT_ROWS: usize = 32;
static mut CONTACT: [[f64; 5]; CONTACT_ROWS] = [[0.; 5]; CONTACT_ROWS];

#[no_mangle]
pub extern "C" fn open_contact_rows() -> usize {
    addr_of!(CONTACT) as usize
}

#[no_mangle]
pub extern "C" fn open_contact(count: usize, t: f64) {
    let current = unsafe { CURRENT };
    let rows = unsafe { &mut *core::ptr::addr_of_mut!(CONTACT) };
    for row in &mut rows[..count.min(CONTACT_ROWS)] {
        let surface = sample::<true>(row[0], row[1], t, 0., 0., current, 0., false);
        row[2..].copy_from_slice(&surface[..3]);
    }
}

#[no_mangle]
pub extern "C" fn open_flow(x: f64, z: f64, t: f64, depth: f64, current: f64) {
    let q = sample::<false>(x, z, t, 0., 0., current, depth.max(0.), true);
    unsafe { RESULT[8..].copy_from_slice(&[q[4], q[3], q[5], q[7]]) }
}
// The horizontal chart and the far-field taper do not depend on weather.
// Their f32 sample locations are also the positions submitted to WebGL.
#[no_mangle]
pub extern "C" fn open_init() -> usize {
    let g = unsafe { &mut *addr_of_mut!(GRID) };
    for i in 0..N {
        let r = i as f64 - HALF as f64;
        let a = r / HALF as f64;
        g.coord[i] = (r * 0.236 + 57. * pow(a, 5.) + 512. * pow(a, 15.)) as f32;
    }
    for j in 0..N {
        for i in 0..N {
            let k = j * N + i;
            let x = g.coord[i];
            let z = g.coord[j];
            g.pos[k] = [x, 0., z];
            let q = hypot(x as f64, z as f64) / 66.;
            g.fade[k] = (q * q) as f32;
        }
    }
    N
}

#[derive(Clone, Copy, Default)]
struct MeshTrain {
    phase: [f64; 2],
    height: f64,
    harmonic: f64,
    acceleration: f64,
}

// A regular grid repeats the depth/refraction coordinate across an
// entire row (reef or Bay) or column (Gate). The other coordinate
// contributes a linear phase. Prepare both axes once and compose their
// sin/cos pairs at each vertex. The point/contact samplers keep their
// existing evaluation and order of operations.
fn mesh_elevation(
    normal: &[MeshTrain],
    tangent: &[[f64; 2]],
    x: f64,
    z: f64,
) -> (f64, f64) {
    let (wind, swell) = envelopes(x, z, 0., 0.);
    let gate = if normal.len() > 5 { gate::at::<false>(x, z, 0., 0.) } else { None };
    let (mut y, mut acc) = (0., 0.);
    for (i, (n, &[tc, ts])) in normal.iter().zip(tangent).enumerate() {
        let [nc, ns] = n.phase;
        let co = nc * tc - ns * ts;
        let co2 = 2. * co * co - 1.;
        let mut u = n.height * co;
        let mut v = n.harmonic * co2;
        if i == 5 {
            if let Some(p) = gate {
                let si = ns * tc + nc * ts;
                u += p.d[0] * co - p.d[1] * si;
                v += p.d[2] * co2 - p.d[3] * 2. * si * co;
            }
        }
        let gain = if i == 5 { swell.a } else { wind.a };
        y += gain * (u + v);
        acc += gain * (u + 4. * v) * n.acceleration;
    }
    (y, acc)
}

#[no_mangle]
pub extern "C" fn open_mesh(x: f64, z: f64, t: f64) {
    let terms = trains(unsafe { &*addr_of!(SPECTRUM) });
    let g = unsafe { &mut *addr_of_mut!(GRID) };
    let is_gate = unsafe { GATE };
    let is_reef = unsafe { REEF };
    let coherent = ripple::enabled();
    let clock = if coherent { ripple::clock(t) } else { ripple::Pair::default() };
    let mut wave_cols = [ripple::Axis::default(); N];
    let mut wave_rows = [ripple::MeshRow::default(); N];
    let mut normal = [[MeshTrain::default(); TERMS]; N];
    let mut tangent = [[[0.; 2]; TERMS]; N];
    let mut ray_weights = [weights(x, z); N];
    for k in 0..N {
        let px = x + g.coord[k] as f64;
        let pz = z + g.coord[k] as f64;
        let w = weights(px, pz);
        ray_weights[k] = w;
        if coherent {
            wave_cols[k] = ripple::Axis::new(px);
            if let Some(row) = ripple::Row::at(pz) {
                wave_rows[k] = row.mesh(clock);
            }
        }
        for (i, c) in terms.iter().enumerate() {
            let r = ray(i);
            let front = w.normal_phase(r) - c[6] * t + c[7];
            let across = if is_gate { pz * c[2] } else { px * c[1] };
            let sigma = if is_gate {
                c[6] - unsafe { CURRENT } * w.dot(r, w.d, 0)
            } else {
                c[5]
            };
            let gain = if i == 0 { 1. - wave_rows[k].blend } else { 1. };
            normal[k][i] = MeshTrain {
                phase: [cos(front), sin(front)],
                height: gain*w.level(r, 1),
                harmonic: gain*w.level(r, 2),
                acceleration: sigma * sigma / 9.81,
            };
            tangent[k][i] = [cos(across), sin(across)];
        }
    }
    let count = terms.len();
    for j in 0..N {
        let world_z = z + g.coord[j] as f64;
        for i in 0..N {
            let k = j * N + i;
            let world_x = x + g.coord[i] as f64;
            let (normal_axis, tangent_axis) = if is_gate { (i, j) } else { (j, i) };
            let (mut height, mut acc) = mesh_elevation(
                &normal[normal_axis][..count], &tangent[tangent_axis][..count], world_x, world_z,
            );
            if coherent && wave_rows[j].blend > 0. {
                let (y, a) = wave_rows[j].height(&wave_cols[i]);
                height += y;
                acc += a;
            }
            let r2 = g.fade[k] as f64;
            let fade = 1. / (1. + if is_gate { 0.163 * r2 * r2 } else { r2 });
            g.pos[k][1] = (fade * height) as f32;
            let white = if is_reef {
                whitewater(acc, height, ray_weights[normal_axis])
            } else {
                spill(acc)
            };
            g.slope[k][2] = (white * fade) as f32;
        }
    }
    // Finite differences of the f32 displacement keep shading on the
    // rendered shape. Leave the horizon boundary flat.
    for j in 1..N - 1 {
        let dz = g.coord[j + 1] as f64 - g.coord[j - 1] as f64;
        for i in 1..N - 1 {
            let k = j * N + i;
            let dx = g.coord[i + 1] as f64 - g.coord[i - 1] as f64;
            let a = g.pos[k - 1][1] as f64;
            let b = g.pos[k + 1][1] as f64;
            let c = g.pos[k - N][1] as f64;
            let d = g.pos[k + N][1] as f64;
            g.slope[k] = [((a - b) / dx) as f32, ((c - d) / dz) as f32, g.slope[k][2]];
        }
    }
}

// Surface spray is a tracer, not a second impulse on the board. Reconstruct
// one active emission per patch from world space so frame rate and camera
// movement cannot reset windrows. Follow the *water* at detachment and
// entrain some air. The faster crest can then overtake and swallow spray.
const RADIUS: i32 = 29;
const CAPACITY: usize = ((2 * RADIUS + 1) * (2 * RADIUS + 1) * 4) as usize;
static mut CAPS: [[f32; 5]; CAPACITY] = [[0.; 5]; CAPACITY];
#[no_mangle]
pub extern "C" fn open_caps() -> usize {
    addr_of_mut!(CAPS) as usize
}
#[no_mangle]
pub extern "C" fn open_capacity() -> usize {
    CAPACITY
}

#[no_mangle]
pub extern "C" fn open_spindrift(x: f64, z: f64, t: f64, current: f64, wind: f64) -> usize {
    let terms = unsafe { &*addr_of!(SPECTRUM) };
    if !unsafe { GATE } || terms[0][0] == 0. {
        return 0;
    }
    let drops = unsafe { &mut *addr_of_mut!(CAPS) };
    let mut count = 0;
    let ix = crate::floor(x) as i32;
    let iz = crate::floor(z) as i32;
    for j in iz - RADIUS..=iz + RADIUS {
        for i in ix - RADIUS..=ix + RADIUS {
            let mut seed =
                (i as u32).wrapping_mul(0x9e3779b1) ^ (j as u32).wrapping_mul(0x7f4a7c15);
            seed ^= seed >> 15;
            let mut rnd = || {
                seed = seed.wrapping_mul(1664525).wrapping_add(1013904223);
                seed as f64 / 4294967296.
            };
            let a = i as f64 + rnd();
            let b = j as f64 + rnd();
            let dist2 = (a - x) * (a - x) + (b - z) * (b - z);
            if dist2 > 756. {
                continue;
            }
            let clock = t / 0.75 + rnd();
            let age = 0.75 * (clock - crate::floor(clock));
            let (y, acc) = elevation(terms, a, b, t - age);
            let white = spill(acc);
            if white < 0.04 {
                continue;
            }
            let q = sample::<false>(a, b, t - age, 0., 0., current, 0., false);
            let fade = ((756. - dist2) / 230.).min(1.) * (age * 15.).min(1.) * (1. - age / 0.75);
            for _ in 0..4 {
                let size = rnd();
                let lift = (1.45 + 1.72 * white) * (0.68 + 0.55 * rnd());
                let drag = 1.8 - size;
                let flight = (1. - crate::exp(-age * drag)) / drag;
                let dx =
                    (q[4] + 1.65 * (rnd() - 0.5)) * flight + terms[0][3] * wind * (age - flight);
                let dz =
                    (q[5] + 1.65 * (rnd() - 0.5)) * flight + terms[0][4] * wind * (age - flight);
                let h = y + 0.06 + (lift + q[3] + q[1] * q[4] + q[2] * q[5]) * flight
                    - 9.81 * (age - flight) / drag;
                let altitude = h - elevation(terms, a + dx, b + dz, t).0;
                if altitude <= 0. {
                    continue;
                }
                let alpha = white * fade * (altitude * 9.).min(1.);
                drops[count] = [
                    (a - x + dx) as f32,
                    h as f32,
                    (b - z + dz) as f32,
                    (0.07 + size * size * 0.46 + age * 0.26) as f32,
                    alpha as f32,
                ];
                count += 1;
            }
        }
    }
    count
}
