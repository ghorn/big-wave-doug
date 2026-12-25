// Complex wave-height corrections for Crissy's long Pacific swell. All
// derivatives come from a single tensor cubic, including at phase nodes.
use core::ptr::{addr_of, addr_of_mut};
const NX: usize = 321;
const NZ: usize = 241;
const STEP: f64 = 15.;
const STRIDE: usize = 6;
static mut FIELD: [[f32; STRIDE]; NX*NZ] = [[0.; STRIDE]; NX*NZ];
static mut ENABLED: bool = false;

#[no_mangle]
pub extern "C" fn gate_field() -> usize { addr_of_mut!(FIELD) as usize }
#[no_mangle]
pub extern "C" fn gate_enable(on: bool) { unsafe { ENABLED = on } }
#[inline]
pub fn enabled() -> bool { unsafe { ENABLED } }

#[derive(Clone,Copy,Default)]
pub struct Field {
    pub d:[f64;STRIDE],  // residual complex A,B, depth and wavenumber
    pub x:[f64;4],
    pub z:[f64;4],
    pub along:[f64;4], // second derivative along the supplied velocity
}
fn basis(u:f64)->([f64;4],[f64;4],[f64;4]){
    let t=u-(u as usize) as f64;
    let q=1.-t;
    let s=1./STEP;
    let ss=s*s;
    ([q*q*q/6.,(4.-6.*t*t+3.*t*t*t)/6.,(4.-6.*q*q+3.*q*q*q)/6.,t*t*t/6.],
     [-0.5*q*q*s,(1.5*t*t-2.*t)*s,(2.*q-1.5*q*q)*s,0.5*t*t*s],
     [q*ss,(3.*t-2.)*ss,(3.*q-2.)*ss,t*ss])
}
#[inline]
pub fn at<const FULL: bool>(x:f64,z:f64,vx:f64,vz:f64)->Option<Field>{
    if !enabled(){return None}
    let u=(x+5220.)/STEP;
    let v=(z+3000.)/STEP;
    if u<1.||v<1.||u>=(NX-2) as f64||v>=(NZ-2) as f64{return None}
    let base=(u as usize-1)*NZ+(v as usize-1);
    let (wx,x1,x2)=basis(u);
    let (wz,z1,z2)=basis(v);
    let data=unsafe{&*addr_of!(FIELD)};
    let mut q=Field::default();
    for i in 0..4 {
        for j in 0..4 {
            let p=data[base+i*NZ+j];
            let w=wx[i]*wz[j];
            for k in 0..if FULL{STRIDE}else{4}{q.d[k]+=w*p[k] as f64}
            if FULL{
                let dd=vx*vx*x2[i]*wz[j]+vz*vz*wx[i]*z2[j]+2.*vx*vz*x1[i]*z1[j];
                for k in 0..4{
                    q.x[k]+=x1[i]*wz[j]*p[k] as f64;
                    q.z[k]+=wx[i]*z1[j]*p[k] as f64;
                    q.along[k]+=dd*p[k] as f64;
                }
            }
        }
    }
    Some(q)
}
