'use strict';
// 本站进出线。复用游戏的区间控制点、曲线与坡道规则，局部预览不写入建设草案。
(function(CM){
  const M=CM.Metro,m=CM.CFG.CELL_M,gap=CM.StationCut.gap;
  const smooth=t=>t<=0?0:t>=1?1:t*t*(3-2*t);
  class Approaches {
    constructor(net,sid,city){
      this.sid=sid;this.city=city;this.net=net;
      this.adj=new Map();
      for(const seg of Object.values(net.segments))for(const id of [seg.a,seg.b]){
        if(!this.adj.has(id))this.adj.set(id,[]);
        this.adj.get(id).push(seg);
      }
      this.paths=[];
    }
    read(layout,shape){
      const key=JSON.stringify([layout.platforms,layout.transfers,layout.size]);
      if(this.key===key)return this.paths;
      const {net,sid,adj}=this,st=net.stations[sid],paths=this.paths=[];
      if(!adj.has(sid)){this.key=key;return paths;}
      const stations=Object.create(net.stations);
      const node=stations[sid]={...st,design:layout,pd:{...st.pd},po:{...st.po},lv:{...st.lv}};
      const trial={...net,stations,segments:{}};
      // 切线只依赖区间端点和它们相邻的区段。保留虚拟控制点另一侧的切线。
      const used=new Set();
      const index=id=>{
        if(used.has(id))return;
        used.add(id);for(const seg of adj.get(id)||[])trial.segments[seg.id]=seg;
      };
      index(sid);
      for(const p of layout.platforms)if(p.lid){
        node.pd[p.lid]=p.angle;node.po[p.lid]=[p.x/m,p.y/m];
        node.lv[p.lid]=CM.StationDesign.type(p.floor);
      }
      const pair=layout.transfers.find(v=>v.kind==='shared');
      for(const seg of adj.get(sid)){
        const i=layout.platforms.findIndex(p=>p.lid===seg.line);
        if(i<0)continue;
        const q=layout.platforms[i],first=pair?.b===q.lid?layout.platforms.find(v=>v.lid===pair.a):null;
        const ly=shape(first||q),fm=CM.R?.lineFormOf?.(q.lid,net);
        const c=Math.cos(q.angle),s=Math.sin(q.angle),dir=M.stationTangent(trial,seg,sid);
        const sign=c*dir[0]+s*dir[1]<0?-1:1;
        const turn=(q.track==='tail'||q.track==='pocket')&&sign===(q.end===-1?-1:1);
        const extra=turn||q.track==='passing'?CM.StationDesign.trackLength(q):0;
        const start=ly.half+extra,tc=fm?.tc||2.4;
        const split=first||q.track==='passing'?ly.inner:turn&&q.track==='pocket'?Math.max(ly.tk,4.8):ly.tk;
        const z=q.floor*gap+(q.floor===0?.49:0);
        const result=[],seen=new Set();
        let id=sid,section=seg,total=0;
        while(section&&!seen.has(section)&&total<start+540){
          seen.add(section);
          const reverse=section.b===id,next=reverse?section.a:section.b;
          if(!stations[next])break;
          index(next);
          const ctrl=M.segControl(trial,section);
          const points=ctrl.arc?M.segGeom(trial,section,this.city).pts:
            (ctrl.smooth?M.splineCurve:M.trackCurve)(ctrl,!!ctrl.plat,.048);
          if(points.length<2)break;
          const cum=CM.U.cumLen(points),lenC=cum[cum.length-1];
          const h=M.segHeight(trial,section,{pts:points,cum,lenC});
          const from=M.typeH(node.lv[q.lid]);
          for(let k=0;k<points.length;k++){
            const j=reverse?points.length-1-k:k;
            const d=total+(reverse?lenC-cum[j]:cum[j])*m;
            if(result.length&&d<=result[result.length-1].d+.01)continue;
            result.push({d,x:(points[j][0]-st.x)*m,y:(points[j][1]-st.y)*m,h:h[j],from});
            if(d>=start+540)break;
          }
          total+=lenC*m;
          if(!M.isVirt(stations[next]))break;
          id=next;section=(adj.get(next)||[]).find(e=>e.line===q.lid&&!seen.has(e));
        }
        if(result.length<2)continue;
        const stop=Math.min(start+520,result[result.length-1].d);
        if(stop<=start+1)continue;
        const nodes=[];
        let j=1;
        // 站内保留真实股道间距，过站端后逐步并回线路中心线。较短区间在相邻站点截止。
        for(let d=start;d<stop+5;d+=5){
          const u=Math.min(d,stop);
          while(j+1<result.length&&result[j].d<u)j++;
          const a=result[j-1],b=result[j],t=(u-a.d)/(b.d-a.d),k=smooth((u-start)/Math.min(65,stop-start));
          const z0=a.h+(b.h-a.h)*t;
          const floorZ=z0<0?z0/M.typeH('underground')*(-2*gap):z0/M.typeH('elevated')*gap;
          const reference=a.from<0?-2*gap:a.from>0?gap:0;
          const pos=q.floor===0?.49:0;
          const delta=(floorZ-reference)*k+(reference+pos-z)*smooth((u-start)/260);
          const x=q.x+sign*c*u,y=q.y+sign*s*u;
          nodes.push({x:x+(a.x+(b.x-a.x)*t-x)*k,y:y+(a.y+(b.y-a.y)*t-y)*k,
            z:z+delta,d:u-start,off:split+(tc-split)*k});
          if(u===stop)break;
        }
        for(let n=0;n<nodes.length;n++){
          const p=nodes[n],a=nodes[n-1]||p,b=nodes[n+1]||p;
          const dx=b.x-a.x,dy=b.y-a.y,l=Math.hypot(dx,dy);
          p.nx=n&&l?-(dy/l):-s*sign;p.ny=n&&l?(dx/l):c*sign;
        }
        paths.push({nodes,sign,i,floor:q.floor,lid:q.lid,color:CM.StationDesign.color(net,q.lid)||'#5385ac'});
      }
      this.key=key;return paths;
    }
    static plan(ctx,tf,paths,level,selected,dark){
      const s=tf.scale;
      ctx.save();ctx.lineJoin=ctx.lineCap='round';
      for(const path of paths){
        if(level!=null&&level!==path.floor)continue;
        const active=selected?.kind!=='platform'||selected.i===path.i;
        ctx.globalAlpha=active?.94:.62;
        const line=(side,col,w)=>{
          ctx.beginPath();
          path.nodes.forEach((p,i)=>{
            const x=tf.x+(p.x+side*p.off*p.nx)*s,y=tf.y+(p.y+side*p.off*p.ny)*s;
            if(i)ctx.lineTo(x,y);else ctx.moveTo(x,y);
          });
          ctx.lineWidth=w;ctx.strokeStyle=col;ctx.stroke();
        };
        for(const d of [-1,1])line(d,dark?'#1f3148':'#ffffff',Math.max(3.8,s*3.5));
        for(const d of [-1,1])line(d,path.color,Math.max(1.85,s*1.85));
      }
      ctx.restore();
    }
    // 预览列车沿本站原有股道和区间运行。单端接轨时沿来路折返，无接轨的预留站台不生成区间。
    static movement(paths,p,q,len,off,index,express=false){
      const list=paths.filter(a=>a.lid===p.lid),sign=off>0?1:-1;
      if(!list.length)return null;
      const side=d=>list.find(a=>a.sign===d);
      const out=side(sign)||list[0],into=side(-sign)||list[0],base=list[0].nodes[0].z;
      const extra=CM.StationDesign.trackLength(p);
      const ext=d=>p.track==='passing'||d===(p.end===-1?-1:1)?extra:0;
      const travel=a=>len+ext(a.sign)+Math.min(140,a.nodes[a.nodes.length-1].d);
      const point=(u,path)=>{
        const abs=Math.abs(u),d=abs-len-ext(path.sign);
        if(d<=0||u*path.sign<0){
          let b=off;
          if(abs>len&&extra){
            const target=sign*path.nodes[0].off;
            b+=(target-off)*smooth((abs-len)/(p.track==='pocket'?Math.min(42,extra*.17):extra));
          }
          return [q.x+q.c*u-q.s*b,q.y+q.s*u+q.c*b,base];
        }
        const nodes=path.nodes,j=Math.min(nodes.length-2,Math.floor(d/5));
        const a=nodes[j],b=nodes[j+1],t=(d-a.d)/(b.d-a.d);
        const v=path.sign*sign;
        const x=a.x+v*a.off*a.nx,y=a.y+v*a.off*a.ny;
        return [x+t*(b.x+v*b.off*b.nx-x),y+t*(b.y+v*b.off*b.ny-y),a.z+t*(b.z-a.z)];
      };
      const stop={c:1,s:0,x:0,y:0,z:0};
      return center=>time=>{
        if(time==null)return stop;
        const seconds=(time*.001+index*8.1)%32;
        const departing=seconds<=16,route=departing?out:into;
        const t=departing?seconds:32-seconds;
        if(!express&&t<3)return stop;
        const v=express?t/13:Math.pow((t-3)/11,1.7);
        const pos=route.sign*v*travel(route)+center;
        if(Math.abs(pos)>travel(route)-9.5)return null;
        const [x,y,z]=point(pos,route),a=point(pos-6.5,route),b=point(pos+6.5,route);
        const dx=b[0]-a[0],dy=b[1]-a[1],r=Math.hypot(dx,dy)||1;
        const c=(dx*q.c+dy*q.s)/r,s=(dy*q.c-dx*q.s)/r;
        const X=q.x+center*q.c-off*q.s,Y=q.y+center*q.s+off*q.c;
        return {x:x-c*X+s*Y,y:y-s*X-c*Y,z:z-base,c,s};
      };
    }
    static solid(paths,visible,beam,box,track,city){
      for(const path of paths){
        if(!visible(path.floor))continue;
        const obj={kind:'platform',i:path.i},order=path.floor*10;
        const pt=(p,offset,lift)=>[p.x+offset*p.nx,p.y+offset*p.ny,p.z+lift];
        for(let i=1;i<path.nodes.length;i++){
          const a=path.nodes[i-1],b=path.nodes[i];
          if(b.d>(city?430:145))break;
          if(path.floor<0&&b.d>150)break;
          if(a.z< -4&&b.z< -4&&b.d<=110){
            // 线路随坡度变化，敞开隧道顶部，管片接缝、检修道和线色灯带保持在真实隧道旁。
            const side=Math.max(a.off,b.off)+2.55;
            beam(pt(a,0,-1.06),pt(b,0,-1.06),side*2,'#465569',obj,order+.08,1,false);
            for(const sd of [-1,1]){
              const wall=(v,h,w,c)=>beam(pt(a,sd*(a.off+v),h),pt(b,sd*(b.off+v),h),w,c,obj,order+.1,1,false);
              wall(2.45,-.32,1,'#8997a3');
              wall(2.72,.17,.75,'#b5c4cf');
              wall(2.88,.59,.51,path.color);
              wall(3.06,1.12,.6,'#788d9a');
              const q={x:a.x,y:a.y,c:a.ny,s:-a.nx};
              box(q,0,sd*(a.off+2.85),a.z-1.6,.21,.46,4.6,'#657688',obj,order+.23);
              if(i%3===0)box(q,0,sd*(a.off+2.84),a.z+2.8,.62,.47,.26,'#ffedbf',obj,order+.3);
            }
          }
          if(a.z>2&&b.z>2)beam(pt(a,0,-.89),pt(b,0,-.89),2*Math.max(a.off,b.off)+3.7,'#65788d',obj,order+.12,1,false);
          if(a.z>2&&i%6===2){
            const pier={x:a.x,y:a.y,c:a.ny,s:-a.nx};
            box(pier,0,0,0,1.35,1.85,a.z-1.25,'#8a9cac',obj,order,1,false,'round');
            box(pier,0,0,a.z-1.48,1.5,a.off+1.4,.63,'#8799ab',obj,order);
          }
          for(const d of [-1,1]){
            const run=(offset,width,h,col,n)=>beam(pt(a,d*a.off+offset,h),pt(b,d*b.off+offset,h),width,col,obj,order+n,1,false);
            run(0,3.8,-.42,track,.8);
            run(-.71,.22,-.21,'#c4d2db',1.1);
            run(.71,.22,-.21,'#c4d2db',1.1);
            run(d*1.49,.77,-.23,path.color,1.2);
          }
        }
      }
    }
  }
  CM.StationApproaches=Approaches;
})(window.CM);
