'use strict';
// 本站进出线。复用游戏的区间控制点、曲线与坡道规则，局部预览不写入建设草案。
(function(CM){
  const M=CM.Metro,D=CM.StationDesign,m=CM.CFG.CELL_M,gap=CM.StationCut.gap;
  const both=[-1,1],single=[0];
  // 区间采样法线朝站外，站台横轴固定。换端时翻转横偏，保证同一股道两端线色一致。
  const stripe=(path,d)=>path.colors[(path.direction?path.direction>0:d*path.sign<0)&&path.colors.length>1?1:0];
  const smooth=t=>t<=0?0:t>=1?1:t*t*(3-2*t);
  // 站内图纸的层距可拉开，主地图 B1、B2、高架的标高差也不相同。按相邻轨面插值，
  // 让同层水平线在任意层距都和站台齐平，坡道仍沿用实际区间的纵断面。
  const heights=Array.from({length:8},(_,i)=>Math.fround(M.floorH(i-4)));
  function deckZ(h,spacing){
    let i=1;
    while(i<heights.length-1 && h>heights[i])i++;
    const a=i-5,b=i-4,w=(h-heights[i-1])/(heights[i]-heights[i-1]);
    return CM.U.lerp(a===0?.49:a*spacing,b===0?.49:b*spacing,w);
  }
  class Approaches {
    constructor(net,sid,city){
      this.sid=sid;this.city=city;this.net=net;
      this.adj=new Map();
      for(const seg of Object.values(net.segments))for(const id of [seg.a,seg.b]){
        if(!this.adj.has(id))this.adj.set(id,[]);
        this.adj.get(id).push(seg);
      }
      this.paths=[];
      // 本站及其至下一座实体车站的虚拟点链路。站台动画期间不遍历全网。
      const reach=this.reach=new Set([sid]);
      for(const id of reach)for(const seg of this.adj.get(id)||[]){
        const next=id===seg.a?seg.b:seg.a;
        if(net.stations[next]&&M.isVirt(net.stations[next]))reach.add(next);
      }
      const g=CM.game,d=g?.draft,compiled=d?.compVer===d?.ver?d?.compiled:null;
      const active=compiled?.net===net?compiled:g?.compiled;
      this.tiers=active?.net===net?active.tiers:this.adj.has(sid)?M.depthTiers(net):null;
    }
    sample(layout,pair){
      const {net,sid,adj}=this,st=net.stations[sid];
      const stations=Object.create(net.stations);
      const node=stations[sid]={...st,design:layout,pd:{...st.pd},po:{...st.po},lv:{...st.lv}};
      const trial={...net,stations,segments:{}};
      // 切线只依赖区间端点和它们相邻的区段。保留虚拟控制点另一侧的切线。
      const used=new Set();
      const index=id=>{
        if(used.has(id))return;
        used.add(id);for(const seg of adj.get(id)||[])trial.segments[seg.id]=seg;
      };
      // 把下一座实体站的相邻区段也放入切线索引，只对通向本站的区间取样。
      const sections=new Set();
      for(const id of this.reach)for(const seg of adj.get(id)||[]){
        index(seg.a);index(seg.b);sections.add(seg);
      }
      for(const p of layout.platforms)if(p.lid){
        node.pd[p.lid]=p.angle;node.po[p.lid]=[p.x/m,p.y/m];
        node.lv[p.lid]=D.type(p.floor);
      }
      if(pair)node.xp=[pair.a,pair.b];else delete node.xp;
      const geometry=new Map(),profiles=new Map();
      M.withSegIndex([trial],()=>{
        for(const seg of sections)geometry.set(seg.id,M.profileGeometry(trial,seg));
      });
      // 相邻站之后的区间只供切线使用，不能把被截断的下一段共线分支拿来计算本段坡道。
      const spine={...trial,segments:{}};
      for(const seg of sections)spine.segments[seg.id]=seg;
      const tiers=M.prepareRailProfiles(spine,this.tiers,geometry);
      for(const seg of sections)profiles.set(seg,M.segHeight(spine,seg,geometry.get(seg.id),tiers));
      return {trial,stations,geometry,profiles};
    }
    read(layout,shape,spacing=gap){
      const {net,sid,adj}=this,st=net.stations[sid];
      if(!adj.has(sid))return this.paths;
      const key=JSON.stringify([layout.platforms,layout.transfers,layout.size,layout.coGroups]);
      if(this.key===key&&this.spacing===spacing)return this.paths;
      const pair=layout.transfers.find(v=>v.kind==='shared'),paths=this.paths=[];
      // 分层动画只改变展示层距，复用曲线和坡道采样。
      if(this.key!==key)this.cache=this.sample(layout,pair);
      const {trial,stations,geometry,profiles}=this.cache;
      // 共轨区间只建一份预览，但保留各线路的分岔及进出路径。使用设计图的实体组，
      // 独立设置过站位或楼层的旧站即使路线重叠，也不会在预览中被折叠。
      const shared=new Map();
      for(const seg of adj.get(sid)){
        const own=layout.platforms.find(p=>p.lid===seg.line);
        if(!own)continue;
        const q=D.coHost(layout,own),i=layout.platforms.indexOf(q);
        const first=pair?.b===q.lid?layout.platforms.find(v=>v.lid===pair.a):null;
        const ly=shape(first||q),fm=CM.R?.lineFormOf?.(q.lid,net);
        const c=Math.cos(q.angle),s=Math.sin(q.angle),dir=M.stationTangent(trial,seg,sid);
        const sign=c*dir[0]+s*dir[1]<0?-1:1;
        const turn=(q.track==='tail'||q.track==='pocket')&&sign===(q.end===-1?-1:1);
        const extra=turn||q.track==='passing'?D.trackLength(q):D.reserveLength(q);
        const start=ly.half+extra,tc=fm?.tc||2.4;
        const split=first||q.track==='passing'?ly.inner:turn&&q.track==='pocket'?Math.max(ly.tk,4.8):ly.tk;
        const z=(q.displayLevel??q.floor)*spacing+(q.floor===0?.49:0);
        const result=[],seen=new Set(),keys=[];
        let id=sid,section=seg,total=0;
        while(section&&!seen.has(section)&&total<start+540){
          seen.add(section);
          if(layout.coGroups?.length)keys.push(M.trackKey(section));
          const reverse=section.b===id,next=reverse?section.a:section.b;
          if(!stations[next])break;
          const {pts:points,cum,lenC}=geometry.get(section.id);
          if(points.length<2)break;
          const h=profiles.get(section);
          for(let k=0;k<points.length;k++){
            const j=reverse?points.length-1-k:k;
            const d=total+(reverse?lenC-cum[j]:cum[j])*m;
            if(result.length&&d<=result[result.length-1].d+.01)continue;
            result.push({d,x:(points[j][0]-st.x)*m,y:(points[j][1]-st.y)*m,h:h[j]});
            if(d>=start+540)break;
          }
          total+=lenC*m;
          if(!M.isVirt(stations[next]))break;
          id=next;section=(adj.get(next)||[]).find(e=>e.line===seg.line&&!seen.has(e));
        }
        if(result.length<2)continue;
        const key=keys.length?JSON.stringify([q.lid,sign,keys]):null;
        const prev=key&&shared.get(key);
        if(prev){
          for(const path of prev){
            path.lids.push(seg.line);
            path.colors.push(D.color(net,seg.line));
          }
          continue;
        }
        const stop=Math.min(start+520,result[result.length-1].d);
        if(stop<=start+1)continue;
        const nodes=[];
        let j=1;
        // 站内保留真实股道间距，过站端后逐步并回线路中心线。较短区间在相邻站点截止。
        for(let d=start;d<stop+5;d+=5){
          const u=Math.min(d,stop);
          while(j+1<result.length&&result[j].d<u)j++;
          const a=result[j-1],b=result[j],t=(u-a.d)/(b.d-a.d),k=smooth((u-start)/Math.min(65,stop-start));
          const floorZ=deckZ(a.h+(b.h-a.h)*t,spacing);
          // 只衰减临时层高动画与叠侧分岔的偏移，已设计的轨道本身不回到默认层。
          const weight=1-smooth((u-start)/260);
          const grade=CM.U.lerp(z,floorZ,k)+k*(z-(q.floor===0?.49:q.floor*spacing))*weight;
          const x=q.x+sign*c*u,y=q.y+sign*s*u;
          nodes.push({x:x+(a.x+(b.x-a.x)*t-x)*k,y:y+(a.y+(b.y-a.y)*t-y)*k,
            z:grade,weight,d:u-start,off:split+(tc-split)*k});
          if(u===stop)break;
        }
        for(let n=0;n<nodes.length;n++){
          const p=nodes[n],a=nodes[n-1]||p,b=nodes[n+1]||p;
          const dx=b.x-a.x,dy=b.y-a.y,l=Math.hypot(dx,dy);
          p.nx=n&&l?-(dy/l):-s*sign;p.ny=n&&l?(dx/l):c*sign;
        }
        const levels=D.platformFloors(q),mate=D.stackMate(layout,q);
        const group=levels.map((floor,deck)=>{
          // 叠侧每层一股道，从站内零偏移向区间对应侧平滑展开，坡道同时回到该区间高度。
          const direction=levels.length>1?(deck?1:-1):0;
          const lane=direction?nodes.map(p=>{
            const across=sign*direction*p.off;
            return {...p,x:p.x+p.nx*across,y:p.y+p.ny*across,off:0,
              z:p.z+(floor-q.floor)*spacing*p.weight};
          }):nodes;
          const color=D.color(net,seg.line);
          const above=mate&&floor>mate.floor?shape(mate).out:0;
          return {nodes:lane,sign,i,floor,lid:seg.line,sys:M.sysId(net.lines[seg.line]),color,colors:[color],lids:[seg.line],direction,extra,above};
        });
        if(key)shared.set(key,group);
        paths.push(...group);
      }
      for(const path of paths){
        if(path.lids.length>1){
          const host=layout.platforms[path.i].lid;
          const group=layout.coGroups.find(a=>a[0]===host);
          if(group){
            path.lids=group.filter(lid=>path.lids.includes(lid));
            path.colors=path.lids.map(lid=>D.color(net,lid));
          }
        }
        path.indices=path.lids.map(lid=>layout.platforms.findIndex(p=>p.lid===lid));
      }
      this.key=key;this.spacing=spacing;return paths;
    }
    static plan(ctx,tf,paths,level,selected,dark){
      const s=tf.scale;
      ctx.save();ctx.lineJoin=ctx.lineCap='round';
      for(const path of paths){
        if(level!=null&&level!==path.floor)continue;
        const active=tf.focus?path.lids.some(k=>tf.focus.has(k)):selected?.kind!=='platform'||path.indices.includes(selected.i);
        ctx.globalAlpha=active?.9:tf.link?.18:.34;
        const line=(side,col,w)=>{
          ctx.beginPath();
          path.nodes.forEach((p,i)=>{
            const x=tf.x+(p.x+side*p.off*p.nx)*s,y=tf.y+(p.y+side*p.off*p.ny)*s;
            if(i)ctx.lineTo(x,y);else ctx.moveTo(x,y);
          });
          ctx.lineWidth=w;ctx.strokeStyle=col;ctx.stroke();
        };
        const sides=path.direction?single:both;
        for(const d of sides)line(d,dark?'#1f3148':'#ffffff',Math.max(3.8,s*3.5));
        for(const d of sides)line(d,stripe(path,d),Math.max(1.85,s*1.85));
      }
      ctx.restore();
    }
    // 预览列车沿本站原有股道和区间运行。单端接轨时沿来路折返，无接轨的预留站台不生成区间。
    static movement(paths,p,q,len,off,index,express=false){
      const list=paths.filter(a=>a.lids.includes(p.lid)&&a.floor===p.floor);
      if(!list.length)return null;
      const sign=list[0].direction||Math.sign(off);
      const side=d=>list.find(a=>a.sign===d);
      const out=side(sign)||list[0],into=side(-sign)||list[0],base=list[0].nodes[0].z;
      const travel=a=>len+a.extra+Math.min(140,a.nodes[a.nodes.length-1].d);
      const point=(u,path)=>{
        const extra=path.extra,abs=Math.abs(u),d=abs-len-extra;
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
        const v=path.direction?0:path.sign*sign;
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
            // 叠侧的两个单线桥各自外挑，叠岛上层用门架跨过下层线路。
            const offset=path.direction*path.sign*3.6;
            const radius=path.above?Math.max(a.off+3,path.above+2):0;
            for(const side of radius?both:single)
              box(pier,0,offset+side*radius,0,1.35,(path.direction||radius)?0.95:1.85,a.z-1.25,'#8a9cac',obj,order,1,false,'round');
            box(pier,0,offset*.5,a.z-1.48,1.5,Math.max(radius+1,a.off+1.4+Math.abs(offset)*.5),.63,'#8799ab',obj,order);
          }
          for(const d of path.direction?single:both){
            const run=(offset,width,h,col,n)=>beam(pt(a,d*a.off+offset,h),pt(b,d*b.off+offset,h),width,col,obj,order+n,1,false);
            if(path.sys==='brt'||path.sys==='maglev'){
              const bus=path.sys==='brt', w=bus?1.76:CM.Metro.maglevHalfBeam();
              run(0,2*w,-.42,bus?'#526072':'#aebbc4',.8);
              run(-w+.09,.16,-.2,'#e1e9ec',1.1);
              run(w-.09,.16,-.2,'#e1e9ec',1.1);
              continue;
            }
            run(0,3.8,-.42,track,.8);
            run(-.71,.22,-.21,'#c4d2db',1.1);
            run(.71,.22,-.21,'#c4d2db',1.1);
            run((d||path.direction*path.sign)*1.49,.77,-.23,stripe(path,d),1.2);
          }
        }
      }
    }
  }
  CM.StationApproaches=Approaches;
})(window.CM);
