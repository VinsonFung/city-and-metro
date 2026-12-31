'use strict';
// 站城连接是“站厅—指定设施”的双向步行边。既不充当地面站口，也不生成新的需求节点。
(function(CM){
  const H=CM.HubLinks={}, rad=Math.PI/180, limit=900;
  const tr=(cn,en)=>CM.I18n?.get()==='en'?en:CM.I18n?.text(cn)??cn;
  const clamp=(v,l,h)=>Math.max(l,Math.min(v,h));
  const english={t2a:'Former Terminal 2',t2b:'Terminal 2 (Queen’s Terminal)',old:'Old terminal',t:'Terminal',main:'Main terminal',mat:'Marine Air Terminal',ctb:'Central terminal',n:'North',s:'South',i:'International',d:'Domestic',sud:'South',ouest:'West',twa:'TWA Flight Center',b0:'Tom Bradley',b1:'Tom Bradley',new:'Terminal',kt:'Terminal',pkx:'Terminal',malton:'Malton',aq1:'Aeroquay 1',t12:'T1 / T2',t13:'T1–3',t2ab:'T2A / T2B',t2cd:'T2C / T2D',t61:'Terminal 1961'};
  H.key=q=>q.id+':'+q.term;
  H.name=q=>{
    const a=q.site, t=q.t;
    const title=tr(q.f.name,a.name);
    if(!t)return title;
    const name=tr(t.name,english[t.id]||t.id.toUpperCase());
    return title.includes(name)?title:title+' · '+name;
  };
  // 局部 x 顺建筑长轴，y 指向横向；全部使用以本站为原点的米制坐标。
  const local=H.local=(o,x,y)=>({x:o.x+x*o.c-y*o.s,y:o.y+x*o.s+y*o.c});
  const axis=(p,angle)=>({...p,angle,c:Math.cos(angle),s:Math.sin(angle)});
  function airport(q){
    const t=q.t, parts=t?.parts||[], a=parts.find(p=>p[0]==='hall')||parts[0];
    let x=0,y=0,w=q.site.w,d=q.site.d,turn=0,style='flat';
    if(a){
      x=a[1];y=a[2];style=a[0];
      if(style==='hall'){w=a[3];d=a[4];style=a[6];}
      else if(style==='round'||style==='saucer'){w=a[3]*2;d=style==='round'?w:a[4]*2;}
      else if(style==='arc'){
        const r=(a[3]+a[4])/2,b=(a[5]+a[6])/2*rad;
        x+=Math.cos(b)*r;y+=Math.sin(b)*r;turn=b+Math.PI/2;
        w=r*Math.abs(a[6]-a[5])*rad;d=a[4]-a[3];
      }else if(style==='pier'){
        w=Math.hypot(a[3]-x,a[4]-y);d=a[5];turn=Math.atan2(a[4]-y,a[3]-x);x=(x+a[3])/2;y=(y+a[4])/2;
      }
    }
    if(w<d){turn+=Math.PI/2;[w,d]=[d,w];}
    q.origin=axis({x:q.x,y:q.y},q.angle);
    const pivot=local(q,x,y);
    Object.assign(q,axis(pivot,q.angle+turn),{form:'air',style,w,d});
    // 主楼长轴与原构件不一定同向。统一将 +y 指向陆侧，办票、安检和接驳口使用同一局部坐标。
    const face=a?.[0]==='hall'?a[7]||'':'';
    const reverse=q.site.negative?.includes(q.term)||face.startsWith('z+')&&!turn||face.startsWith('x-')&&turn;
    if(reverse)Object.assign(q,axis(pivot,q.angle+Math.PI));
    q.body=a;
    const small=d<65||w<140||['old','malton','mat','kt'].includes(q.term);
    const [floor,upper]=q.site.decks?.[q.term]||[0,small?0:1];
    const split=floor!==upper;
    q.room={...axis(pivot,q.angle),w,d,floor};
    q.levels=split?[floor,upper]:[floor];
    q.upper=split?upper:floor;
    // 环楼和弧楼按公共厅中线分段，接驳口始终落在楼板内，不穿越中庭。
    q.wings=[];
    for(const part of parts){
      const [kind,u,v,R,D]=part;
      const add=(x,y,angle,w,d,round=false)=>q.wings.push({...axis(local(q.origin,x,y),q.origin.angle+angle),w,d,floor,round,main:part===a});
      if(kind==='round'&&part[5]>0||kind==='arc'){
        const ring=kind==='round',n=ring?(q.site.sides||24):9;
        const start=ring?(n===4?-Math.PI/4:0):part[5]*rad,step=ring?Math.PI*2/n:(part[6]-part[5])*rad/n;
        const radius=ring?(R+part[5])*.5:(R+D)*.5,depth=ring?R-part[5]:D-R;
        const c=ring&&n<=6?Math.cos(step/2):1;
        for(let i=0;i<n;i++){
          const b=start+(i+.5)*step;
          add(u+radius*c*Math.cos(b),v+radius*c*Math.sin(b),b+Math.PI/2,
            2*radius*c*Math.tan(step/2)+.3,depth*c);
        }
        if(part===a)q.curved=true;
      }else if(kind==='round'&&part!==a&&R>=100){
        add(u,v,0,R*2,R*2,true);
        if(floor<0&&!q.levels.includes(0))q.levels.push(0);
      }
    }
  }
  function railway(q,year){
    const {w,d,bays}=q.site;
    let form=q.site.form;
    // 原址改扩建前只表现旧站的公共部分，既有连接仍沿用原设施编号。
    if(year<q.site.year)form=q.site.old;
    const end=['end','shed','raisedEnd','grand'].includes(form);
    const cross=form==='cross', sunken=form==='westKowloon'||form==='deep'||form==='grand';
    const high=['under','raisedEnd','marunouchi','double','viaduct','wing','atrium'].includes(form);
    const low=['under','raisedEnd','marunouchi','double','side','western','shed','end','grand','cross'].includes(form);
    const floor=sunken&&form!=='grand'?-1:low?0:high?2:1;
    const track=sunken?(q.site.lower??-2):q.site.upper??(high||cross?1:0);
    const a=form==='western',side=form==='side'||form==='marunouchi'||a;
    const cx=end?w*.32:a?w*.16:0,cy=side?(a?1:-1)*d*.32:0;
    const room={...axis(local(q,cx,cy),q.angle+(end?-Math.PI/2:0)),floor,
      w:end?d*.94:a?w*.55:form==='bridge'?w*.27:w*.87,d:end?w*.31:side?d*.34:d*.94};
    if(q.site.flank){
      Object.assign(room,local(q,w*.36,0),{w:w*.22,d:d*.74});
      q.annex={...room,...local(q,-w*.36,0)};
    }
    const tracks=[track];
    if(cross)tracks.push(q.site.lower??-1);
    if(form==='double')tracks.push(2);
    if(form==='grand')tracks.push(-1);
    const levels=[...new Set([floor,...tracks,0])];
    for(let f=-2;f>track;f--)levels.push(f);
    Object.assign(q,{form,room,tracks,levels,w,d,bays,end,side});
  }
  function target(st,f,s,t,year){
    const pos=t||CM.DATA.landmarks?.[f.lmK]||f, m=CM.CFG.CELL_M;
    const q={...axis({x:(pos.x-st.x)*m,y:(pos.y-st.y)*m},(t?.t.rot??s.deg)*rad),
      id:f.id,term:t?.t.id||'',t:t?.t,f,site:s};
    if(s.airport)airport(q);
    else {q.x+=s.east;q.y+=s.south;railway(q,year);}
    const r=q.room;
    // 三组接驳口设在公共厅内侧，不连接轨道、安检内指廊或卫星楼。
    const edge=r.d*(q.form==='marunouchi'?.13:q.form==='disc'||q.form==='oval'?.21:.32);
    const curve=q.curved?q.wings:null;
    q.ports=[-1,0,1].map((k,i)=>{
      const part=curve?.[curve.length===4?i:Math.floor(curve.length*(q.style==='round'?.25-k/6:.5+k/3))];
      const pos=part?local(part,0,part.d*.16):local(r,k*r.w*.325,q.side&&q.form!=='western'?-edge:edge);
      return {...pos,i,floor:r.floor,d:Math.hypot(pos.x,pos.y)};
    });
    q.best=q.ports.reduce((a,b)=>a.d<=b.d?a:b);
    return q;
  }
  function options(city,st,f,year,all=false){
    const s=CM.HubSites[city.mapId]?.[f.id];
    if(!s||f.ext||!CM.Fac.active(f,year,city))return [];
    if(!all&&CM.Juris?.sideRules?.(year)&&CM.Juris.at(city,st.x,st.y)!==CM.Juris.at(city,f.x,f.y))return [];
    const terminals=s.airport?CM.Fac.terminals(f,year):[];
    const parts=terminals.length?terminals.filter(a=>!s.exclude?.includes(a.t.id)):[null];
    return parts.map(t=>target(st,f,s,t,year)).filter(q=>all||q.best.d<=limit);
  }
  H.year=g=>g.city?.clockY??g.model?.year??g.clock.y+((g.clock.m||1)-1)/12;
  // 只有已连接枢纽的启停、航站楼更替或铁路站改造才需要重新编译站内客流。
  H.phase=(city,C,year)=>{
    const table=CM.HubSites[city.mapId];
    if(!table || !C?.stations)return '';
    const seen=new Set(), parts=[];
    for(const st of C.stations){
      if(!st.design?.hubs?.length||!H.valid(st.design.hubs))continue;
      for(const {id} of st.design.hubs){
        if(seen.has(id) || !table[id])continue;
        if(!seen.size)CM.Fac.list(city);
        seen.add(id);
        const f=CM.Fac.byId(id),site=table[id];
        const value=!f||!CM.Fac.active(f,year,city)?'-':site.airport?
          CM.Fac.terminals(f,year).map(a=>a.t.id).join('+') : year<site.year?'old':'open';
        parts.push(id+'@'+value);
      }
    }
    return parts.join(',');
  };
  H.near=(city,st,year)=>{
    const table=CM.HubSites[city?.mapId];
    if(!table||city.nativePhase!=null||st.v||st.portal)return [];
    const result=[];
    CM.Fac.list(city);
    for(const id of Object.keys(table)){
      const f=CM.Fac.byId(id);
      if(f)result.push(...options(city,st,f,year));
    }
    return result.sort((a,b)=>a.best.d-b.best.d);
  };
  // 全图剖面仅在地下近景使用。建筑与车站设计共享一个投影，多个地铁站接入同一厅只画一次。
  H.buildings=(city,year,railOnly=false)=>{
    const table=CM.HubSites[city?.mapId],result=[];
    if(!table||city.nativePhase!=null)return result;
    CM.Fac.list(city);
    for(const id of Object.keys(table)){
      const f=CM.Fac.byId(id);
      if(f&&(!railOnly||!table[id].airport))result.push(...options(city,{x:0,y:0},f,year,true));
    }
    return result;
  };
  H.active=(city,st,p,year=city?.clockY??city?.terrainYear)=>{
    if(!p?.hubs?.length||!H.valid(p.hubs)||!city?.mapId)return [];
    const nearby=H.near(city,st,year);
    const links=[];
    for(const l of p.hubs){
      const q=nearby.find(a=>H.key(a)===H.key(l));
      if(!q)continue;
      const r=H.route(q,p,l);
      if(r.legal)links.push({l,q,r});
    }
    return links;
  };
  H.propose=(q,p)=>({id:q.id,term:q.term,port:q.best.i,level:p.hall>0&&q.form!=='air'&&q.room.floor>=0?1:-1,
    kit:'escalator',belt:q.best.d>=180,bend:0});
  H.route=(q,p,l)=>{
    const end=q.ports[l.port],level=l.level,mid={x:end.x*.5,y:end.y*.5};
    if(l.bend){mid.x-=end.y*.22*l.bend;mid.y+=end.x*.22*l.bend;}
    const meters=2*Math.hypot(mid.x,mid.y), rise=Math.abs(level-p.hall)+Math.abs(level-end.floor);
    const vertical={stairs:.38,escalator:.23,lift:.32}[l.kit]*rise;
    const moving=l.belt?Math.max(0,meters-20):0;
    const minutes=(meters-moving+15)/CM.CFG.walk.mPerMin+moving/112+vertical;
    const cap=rise?({stairs:4800,escalator:7200,lift:1800})[l.kit]:9000;
    const legal=meters<=limit&&(level===-1||q.form!=='air'&&q.room.floor>=0&&p.hall>=0);
    return {end,mid,meters,rise,minutes,cap,legal,level};
  };
  const valid=l=>l&&typeof l.id==='string'&&/^[a-z0-9_]{1,48}$/.test(l.id)&&typeof l.term==='string'&&/^[a-z0-9_]{0,24}$/.test(l.term)&&
    [0,1,2].includes(l.port)&&[-1,1].includes(l.level)&&['stairs','lift','escalator'].includes(l.kit)&&typeof l.belt==='boolean'&&[-1,0,1].includes(l.bend);
  H.valid=a=>Array.isArray(a)&&a.length<=4&&a.every(valid)&&new Set(a.map(H.key)).size===a.length;
  H.clean=({id,term,port,level,kit,belt,bend,meters,climb})=>({id,term,port,level,kit,belt,bend,climb:Number.isInteger(climb)?clamp(climb,0,8):1,meters:clamp(Math.round(+meters||0),0,limit)});
  H.check=(g,st,p)=>{
    const nearby=H.near(g.city,st,H.year(g));
    for(const l of p.hubs){
      const key=H.key(l),q=nearby.find(t=>H.key(t)===key);
      const old=Array.isArray(st.design?.hubs)&&st.design.hubs.find(t=>valid(t)&&H.key(t)===key);
      const same=old&&JSON.stringify(H.clean(old))===JSON.stringify(H.clean(l));
      if(!q&&same)continue;
      if(!q)return tr('枢纽目前不可用，请移除连接','Hub unavailable. Remove the link.');
      const r=H.route(q,p,l);
      if(!r.legal&&same&&st.design.hall===p.hall)continue;
      if(!r.legal)return tr('通道超出 900 米或楼层不符，请调整连接','Change the level or shorten the link to 900 m.');
      if(!same)l.climb=Math.abs(r.end.floor-r.level);
      l.meters=same?H.clean(old).meters:Math.round(r.meters);
    }
    return '';
  };
  H.rate=(l,hall)=>{
    const {meters:m,climb}=H.clean(l);
    return .009+(l.level<0?.00016:.00011)*m+(l.belt?.00004*Math.max(0,m-20):0)+
      (Math.abs(hall-l.level)+climb)*({stairs:.002,escalator:.005,lift:.006}[l.kit]||0);
  };
  // 求解器按站另计闸机到站台的时间及平均进出站口耗时，室内通道只补差额。
  H.access=(city,st,year,facilities,flow,add)=>{
    const p=st.design;
    if(!H.valid(p?.hubs)||!CM.HubSites[city.mapId]||city.nativePhase!=null)return;
    for(const l of p.hubs){
      const k=facilities.ids.indexOf(l.id);
      if(k<0)continue;
      const q=options(city,st,facilities.list[k],year).find(o=>o.term===l.term);
      if(!q)continue;
      const r=H.route(q,p,l);
      const door=flow?.doors?.find(d=>d.indoor===H.key(l));
      if(r.legal)add(k,Math.max(.05,r.minutes+(door?.walk||0)-(flow?.approach||0)),H.key(l));
    }
  };
})(window.CM);
