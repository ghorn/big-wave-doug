// Foil artwork coordinates, in metres from the deck group.
export const foilKeel=.07,foilMount=-.045,foilBottom=-.92;
export const frontBlade={x:-.013,span:.95,chord:.186,sweep:.062,dihedral:-.074};
export const tailBlade={x:-.77,span:.43,chord:.10,sweep:.055,dihedral:.047};
export const fuselage={aft:-.84,fore:.105,radius:.022};
const {abs,sin,cos,sqrt,max}=Math;
export function foilBlade(blade,y,t,a){
  const k=abs(t),w=blade.chord*(.03+.97*sqrt(max(0,1-t*t)));
  return [blade.x-blade.sweep*t*t+.5*w*cos(a),
    y+blade.dihedral*(k**3)+w*(.024*(1+cos(a))+.066*sin(a)*(1+.36*cos(a))),t*blade.span/2];
}
export function foilMast(u,a){
  return [-.317-.056*cos(a)-.015*u,-.045-.875*u,.014*sin(a)];
}
