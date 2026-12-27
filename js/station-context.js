'use strict';
// 设计器开启时游戏已暂停。只采样本站附近的主地图，不移动游戏相机、不启动另一份城市模拟。
(function(CM){
  class District {
    constructor(g,st,roads){
      this.g=g;this.st=st;this.roads=roads;this.m=CM.CFG.CELL_M;
      this.buildings=[];this.labels=[];
      this.dark=document.documentElement.dataset.theme==='dark';
      this.roof=this.dark?'#52657e':'#dde7f0';
      this.read();
    }
    read(){
      const R=CM.R,{st,m,g:{city}}=this;
      if(!R||R.game!==this.g)return;
      const d=500/m;
      const blocks=[];
      for(let j=Math.max(0,Math.floor(st.y-d));j<Math.min(city.H,st.y+d);j++)
        for(let i=Math.max(0,Math.floor(st.x-d));i<Math.min(city.W,st.x+d);i++){
          for(const b of R.cellBuildings?.(j*city.W+i,false)||[]){
            const x=(i+(b[0]+b[2])*.5-st.x)*m,y=(j+(b[1]+b[3])*.5-st.y)*m;
            const rx=(b[2]-b[0])*m/2,ry=(b[3]-b[1])*m/2;
            const dist=Math.hypot(x,y);
            if(!(rx>1&&ry>1&&b[4]>2)||dist>505)continue;
            const a=b[6]||0;
            const tint=this.dark?(b[4]>32?'#455973':'#52647e'):(b[4]>32?'#bccddd':'#d1dfeb');
            blocks.push({x,y,rx,ry,c:Math.cos(a),s:Math.sin(a),height:Math.min(65,b[4]),tint,dist});
          }
        }
      this.buildings=blocks.sort((a,b)=>a.dist-b.dist).slice(0,480);
      const names=new Map();
      for(const r of this.roads)if(r.name)for(let i=1;i<r.pts.length;i++){
        const a=r.pts[i-1],b=r.pts[i],x=(a[0]+b[0])/2,y=(a[1]+b[1])/2;
        const d=Math.hypot(x,y);
        if(d>500||d<48||d>=(names.get(r.name)?.d??Infinity))continue;
        names.set(r.name,{x,y,d,name:r.name});
      }
      this.labels=[...names.values()].sort((a,b)=>a.d-b.d).slice(0,20);
    }
    // 用最近路段的切线。站口在道路两侧时选朝向道路的一端。
    bearing(p,exit=false){
      let best=110,angle=null;
      for(const r of this.roads)for(let i=1;i<r.pts.length;i++){
        const [x,y]=r.pts[i-1],dx=r.pts[i][0]-x,dy=r.pts[i][1]-y;
        const l=dx*dx+dy*dy;if(l<1)continue;
        const k=Math.max(0,Math.min(1,((p.x-x)*dx+(p.y-y)*dy)/l));
        const u=x+k*dx-p.x,v=y+k*dy-p.y,d=Math.hypot(u,v);
        if(d>=best)continue;
        best=d;angle=exit&&d>1?Math.atan2(v,u):Math.atan2(dy,dx);
      }
      return angle;
    }
    tile(detail){
      const side=detail?300:1200,m=this.m;
      const R=CM.R,{city}=this.g;
      if(R?.game!==this.g||!R.drawGround)return null;
      const size=detail?1152:1536,px=size*m/side;
      const x=this.st.x-side/(2*m),y=this.st.y-side/(2*m);
      const c=document.createElement('canvas');c.width=c.height=size;
      const ctx=c.getContext('2d');ctx.setTransform(px,0,0,px,-x*px,-y*px);
      ctx.beginPath();ctx.rect(0,0,city.W,city.H);ctx.clip();
      try{
        R.drawGround(ctx,Math.max(0,x),Math.max(0,y),Math.min(city.W,x+side/m),Math.min(city.H,y+side/m),px);
        ctx.setTransform(size/side,0,0,size/side,size/2,size/2);this.strokes(ctx);
        return c;
      }catch(e){console.warn('Station area map',e);return null;}
    }
    strokes(ctx){
      // 街道预绘到两档底图，避免移动时逐帧描绘整片街区的道路。
      ctx.lineJoin=ctx.lineCap='round';
      for(const r of this.roads){
        ctx.beginPath();r.pts.forEach(([x,y],i)=>i?ctx.lineTo(x,y):ctx.moveTo(x,y));
        ctx.strokeStyle=this.dark?'#99b8d855':'#7c94af70';ctx.lineWidth=r.w+.9;ctx.stroke();
        ctx.strokeStyle=this.dark?'#4f647e':'#f9fcff';ctx.lineWidth=r.w;ctx.stroke();
        if(r.w>7){
          ctx.setLineDash([3,4]);ctx.strokeStyle=this.dark?'#a7bacf':'#afbed0';ctx.lineWidth=.45;ctx.stroke();ctx.setLineDash([]);
        }
      }
    }
    paint(ctx,tf,three){
      const {w,h,x,y,scale:s,yaw,pitch}=tf;
      const c=three?Math.cos(yaw):1,a=three?Math.sin(yaw):0,k=three?Math.sin(pitch):1;
      if(this.base===undefined)this.base=this.tile(false);
      ctx.save();ctx.beginPath();ctx.rect(0,0,w,h);ctx.clip();
      ctx.fillStyle=this.dark?'#1c2b40':'#eef4fa';ctx.fillRect(0,0,w,h);
      ctx.save();ctx.translate(x,y);ctx.transform(c*s,a*s*k,-a*s,c*s*k,0,0);
      if(this.base){
        ctx.drawImage(this.base,-600,-600,1200,1200);
        if(s>2.7){
          if(this.detail===undefined)this.detail=this.tile(true);
          if(this.detail)ctx.drawImage(this.detail,-150,-150,300,300);
        }
      }else this.strokes(ctx);
      ctx.restore();
      ctx.fillStyle=this.dark?'#14203759':'#f5f9fc49';ctx.fillRect(0,0,w,h);
      const placed=[];
      ctx.font='500 11px system-ui,sans-serif';ctx.textAlign='center';ctx.textBaseline='middle';
      for(const p of this.labels){
        const u=x+(p.x*c-p.y*a)*s,v=y+(p.x*a+p.y*c)*s*k;
        if(u<42||u>w-42||v<18||v>h-28||placed.some(q=>Math.abs(q[0]-u)<92&&Math.abs(q[1]-v)<24))continue;
        ctx.lineWidth=3;ctx.strokeStyle=this.dark?'#16263de0':'#ffffffe0';ctx.strokeText(p.name,u,v,92);
        ctx.fillStyle=this.dark?'#a4bbd6':'#627e97';ctx.fillText(p.name,u,v,92);placed.push([u,v]);if(placed.length===5)break;
      }
      ctx.restore();
    }
    release(){
      for(const c of [this.base,this.detail])if(c)c.width=c.height=1;
      this.base=this.detail=null;
    }
  }
  CM.StationContext=District;
})(window.CM);
