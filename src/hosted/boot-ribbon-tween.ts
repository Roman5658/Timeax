// Closed Catmull–Rom interpolation: adjacent spans share the same tangent.
export function ribbonTween(a:number,b:number,c:number,d:number,t:number):number{
 return b+.5*t*(c-a+t*(2*a-5*b+4*c-d+t*(3*(b-c)+d-a)));
}
