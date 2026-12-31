// Ball physics of the wheel, free of any drawing
import {WHEEL_SLOTS} from "../data/diceMachines.ts";
const T=Math.PI*2;export const SLOTS=WHEEL_SLOTS,N=SLOTS.length,P=T/N,BR=.055,GR=1.27;
export const GONGS=[60,120,0,180,270].map(d=>d*Math.PI/180);
const norm=a=>a-T*Math.round(a/T);
export const wheelSpeed=(t,b)=>b*(1+.18*Math.sin(1.3*t)+.08*Math.sin(3.1*t));
export const newBall=()=>({x:0,y:1.44,vx:0,vy:-1.2,calm:0,hit:0,rings:0,age:0,slot:-1});
export function stepBall(b,dt,th,w,gold,onGong,onPin){
  const E=gold?1.9:1.25;b.age+=dt;let r=Math.hypot(b.x,b.y),nx=b.x/r,ny=b.y/r;
  const pl=r<1.02?16:2.5+Math.max(0,b.age-(gold?2:1.2))*6;
  b.vx-=nx*pl*dt;b.vy-=ny*pl*dt;b.x+=b.vx*dt;b.y+=b.vy*dt;r=Math.hypot(b.x,b.y);nx=b.x/r;ny=b.y/r;
  if(r>1.5-BR){const v=b.vx*nx+b.vy*ny;if(v>0){b.vx-=1.5*v*nx;b.vy-=1.5*v*ny}b.x=nx*(1.5-BR);b.y=ny*(1.5-BR)}
  GONGS.forEach((q,j)=>{const gx=Math.cos(q)*GR,gy=Math.sin(q)*GR,dx=b.x-gx,dy=b.y-gy,D=Math.hypot(dx,dy);
    if(D<BR+.09){const ux=dx/D,uy=dy/D,v=b.vx*ux+b.vy*uy;if(v<0){const k=Math.max(1.5,-v)-v;b.vx+=k*ux;b.vy+=k*uy;onGong(j,b)}b.x=gx+ux*(BR+.09);b.y=gy+uy*(BR+.09)}});
  const rel=norm(Math.atan2(b.y,b.x)-th),i=Math.round(rel/P),d=rel-i*P;
  if(r>=.98){const a=th+(i+(d>0?.5:-.5))*P,px=Math.cos(a),py=Math.sin(a),dx=b.x-px,dy=b.y-py,q=Math.hypot(dx,dy),m=BR+.022;
    if(q<m){const ux=dx/q,uy=dy/q,v=(b.vx+w*py)*ux+(b.vy-w*px)*uy;if(v<0){b.vx-=E*v*ux;b.vy-=E*v*uy;b.hit++;onPin()}b.x=px+ux*m;b.y=py+uy*m}}
  else{const tx=-ny,ty=nx,lim=P/2-(BR+.014)/r;let vt=b.vx*tx+b.vy*ty-w*r,vr=b.vx*nx+b.vy*ny;
    if(Math.abs(d)>lim){const s=Math.sign(d);if(vt*s>0)vt*=-.4;const a=th+i*P+s*lim;b.x=Math.cos(a)*r;b.y=Math.sin(a)*r}
    vt*=1-4*dt;if(r<.72){if(vr<0)vr*=-.3;const k=.72/r;b.x*=k;b.y*=k}
    b.vx=nx*vr+tx*(vt+w*r);b.vy=ny*vr+ty*(vt+w*r);b.calm=(r<.78&&Math.hypot(vt,vr)<.25)?b.calm+dt:0}
  if(b.calm>.12||b.age>5)b.slot=((i%N)+N)%N;
}
