'use strict';
// 城市场景沿用现有 GLSL 材质和阴影。WebGPU 直接绘制动态实例并输出整帧。
// 两个图形 API 之间只传场景颜色和深度，不把像素读回 JS。
(function (CM) {
  const shader = `
    struct Frame {
      vp: mat4x4f, sky: vec4f, ground: vec4f, sun: vec4f, direction: vec4f, fog: vec4f,
    }
    @group(0) @binding(0) var<uniform> f: Frame;
    @group(0) @binding(1) var city: texture_2d<f32>;
    @group(0) @binding(2) var zMap: texture_2d<f32>;

    @vertex fn background(@builtin(vertex_index) i: u32) -> @builtin(position) vec4f {
      return vec4f(f32(i & 1u) * 4.0 - 1.0, f32(i & 2u) * 2.0 - 1.0, 0, 1);
    }
    struct Pixel { @location(0) rgb: vec4f, @builtin(frag_depth) z: f32 }
    // zMap 的三个通道是一个 24 位数，必须先逐点解码再重建相机空间位置。
    fn readZ(xy: vec2i) -> f32 {
      let bytes = round(textureLoad(zMap, xy, 0).rgb * 255.0);
      return dot(bytes, vec3f(65536, 256, 1)) / 16777215.0;
    }
    @fragment fn compose(@builtin(position) p: vec4f) -> Pixel {
      let xy = vec2i(p.xy);
      var depth = 1.0;
      if (f.sun.w>0.0) { depth=readZ(xy); }
      return Pixel(textureLoad(city, xy, 0),depth);
    }
    struct Vertex {
      @builtin(position) pos: vec4f,
      @location(0) light: vec3f,
      @location(1) tint: vec4f,
      @location(2) distance: f32
    }
    @vertex fn actor(@location(0) pos: vec3f, @location(1) normal: vec3f,
      @location(2) x: vec4f, @location(3) y: vec4f, @location(4) z: vec4f,
      @location(5) origin: vec4f, @location(6) tint: vec4f) -> Vertex {
      let p = f.vp * (origin + x * pos.x + y * pos.y + z * pos.z);
      let axes = mat3x3f(x.xyz, y.xyz, z.xyz);
      let n = normalize(axes * (normal / max(vec3f(dot(x,x),dot(y,y),dot(z,z)),vec3f(1e-18))));
      let lit = mix(f.ground.rgb, f.sky.rgb, n.y * .5 + .5) + f.sun.rgb * max(dot(n,f.direction.xyz), 0.0);
      return Vertex(vec4f(p.xy, (p.z+p.w)*.5, p.w), lit, tint, p.w);
    }
    override emissive: bool = false;
    @fragment fn shade(v: Vertex) -> @location(0) vec4f {
      let c = v.tint.rgb * select(v.light, vec3f(1.0), emissive);
      return vec4f(mix(c, f.fog.rgb, smoothstep(f.fog.w, f.direction.w, v.distance)), v.tint.a);
    }
  `;

  class GameGPU {
    constructor(V) {
      this.V = V;
      this.geos = new Map();
      this.uniforms = new Float32Array(36);
      this.dir = new V.T.Vector3();
      this.calls = this.triangles = this.frames = 0;
      this.init().catch(e => this.fail(e));
    }
    async init() {
      if (!navigator.gpu || !window.isSecureContext) return;
      const adapter = await navigator.gpu.requestAdapter({ powerPreference:'high-performance' });
      if (this.closed || !adapter || adapter.info?.isFallbackAdapter) return;
      const d = await adapter.requestDevice();
      if (this.closed) { d.destroy(); return; }
      this.device = d;
      d.lost.then(info => this.fail(info.message || info.reason));
      d.addEventListener('uncapturederror', e => { e.preventDefault(); this.fail(e.error.message); });
      const cv = this.cv = document.createElement('canvas');
      cv.id = 'map-gpu'; cv.setAttribute('aria-hidden','true');
      this.context = cv.getContext('webgpu');
      this.format = navigator.gpu.getPreferredCanvasFormat();
      this.context.configure({ device:d, format:this.format, alphaMode:'opaque' });
      const module = d.createShaderModule({ code:shader, label:'City and Metro' });
      const layout = this.layout = d.createBindGroupLayout({entries:[
        { binding:0, visibility:GPUShaderStage.VERTEX|GPUShaderStage.FRAGMENT, buffer:{} },
        { binding:1, visibility:GPUShaderStage.FRAGMENT, texture:{} },
        { binding:2, visibility:GPUShaderStage.FRAGMENT, texture:{} },
      ]});
      const pipeLayout = d.createPipelineLayout({bindGroupLayouts:[layout]});
      const buffers = [0,1].map(shaderLocation => ({arrayStride:12, attributes:[{shaderLocation,offset:0,format:'float32x3'}]}));
      buffers.push({ arrayStride:80, stepMode:'instance', attributes:[0,1,2,3,4].map(i=>({shaderLocation:i+2,offset:16*i,format:'float32x4'})) });
      const make = (mode, count) => {
        const bg = mode === 'city', glow = mode === 'glow';
        const blend = bg ? undefined : {
          color: {srcFactor:'src-alpha',dstFactor:glow?'one':'one-minus-src-alpha'},
          alpha: {srcFactor:'zero',dstFactor:'one'}
        };
        return d.createRenderPipelineAsync({
          layout:pipeLayout, label:mode,
          vertex:{module, entryPoint:bg?'background':'actor', buffers:bg?[]:buffers},
          fragment:{module,entryPoint:bg?'compose':'shade', constants:bg?{}:{emissive:mode!=='lit'},targets:[{format:this.format,blend}]},
          primitive:{topology:'triangle-list',cullMode:bg?'none':'back'},
          depthStencil:{format:'depth24plus',depthWriteEnabled:!glow,depthCompare:bg?'always':'less-equal'},
          multisample:{count}
        });
      };
      this.pipes = {};
      await Promise.all([1,4].map(async n => {this.pipes[n] = await Promise.all(['city','lit','light','glow'].map(m=>make(m,n)));}));
      if (this.closed) return;
      this.uniform = d.createBuffer({size:this.uniforms.byteLength,usage:GPUBufferUsage.UNIFORM|GPUBufferUsage.COPY_DST});
      this.V.cv.after(cv);
      this.ready = true;
    }
    // WebGL 2 的多重采样深度先解析为单样本，再以 24 位无损编码交给合成通道。
    depth(w,h) {
      const {T,r} = this.V, gl = r.getContext();
      if (!this.pack) {
        const z = new T.DepthTexture(w,h,T.UnsignedInt248Type);
        z.format = T.DepthStencilFormat;
        this.target = new T.WebGLRenderTarget(w,h,{depthTexture:z,stencilBuffer:true});
        this.cam = new T.OrthographicCamera(-1,1,1,-1,0,1);
        this.pack = new T.Mesh(new T.PlaneGeometry(2,2),new T.ShaderMaterial({
          uniforms:{src:{value:z}},depthTest:false,depthWrite:false,
          vertexShader:'void main(){gl_Position=vec4(position.xy,0.,1.);}',
          fragmentShader:`uniform highp sampler2D src;
            void main(){
              highp uint z=uint(round(texelFetch(src,ivec2(gl_FragCoord.xy),0).r*16777215.));
              gl_FragColor=vec4(vec3(uvec3(z>>16,z>>8,z)&255u)/255.,1.);
            }`
        }));
        this.pack.frustumCulled = false;
      }
      this.target.setSize(w,h);
      const auto = r.autoClear;
      try {
        r.setRenderTarget(this.target);
        gl.bindFramebuffer(gl.READ_FRAMEBUFFER,null);
        gl.blitFramebuffer(0,0,w,h,0,0,w,h,gl.DEPTH_BUFFER_BIT,gl.NEAREST);
        r.setRenderTarget(null);
        r.autoClear = false;
        r.render(this.pack,this.cam);
        if (!this.depthOK) {
          if (gl.getError() !== gl.NO_ERROR) throw Error('无法共享场景深度');
          this.depthOK = true;
        }
      } finally { r.setRenderTarget(null); r.autoClear = auto; }
    }
    resize(w,h) {
      if (w===this.w && h===this.h) return;
      const d=this.device;
      if (Math.max(w,h)>d.limits.maxTextureDimension2D) throw Error('分辨率超过 WebGPU 设备限制');
      this.releaseFrame();
      this.cv.width=this.w=w; this.cv.height=this.h=h;
      this.samples=w*h<=2500000?4:1;
      const size=this.size=[w,h], usage=GPUTextureUsage.RENDER_ATTACHMENT;
      const image=()=>d.createTexture({size, format:'rgba8unorm', usage:usage|GPUTextureUsage.COPY_DST|GPUTextureUsage.TEXTURE_BINDING});
      this.city=image(); this.zMap=image();
      this.depthView=(this.zBuffer=d.createTexture({size,format:'depth24plus',usage,sampleCount:this.samples})).createView();
      this.msView=this.samples===4?(this.ms=d.createTexture({size,format:this.format,usage,sampleCount:4})).createView():null;
      this.bind=d.createBindGroup({layout:this.layout,entries:[
        {binding:0,resource:{buffer:this.uniform}}, {binding:1,resource:this.city.createView()}, {binding:2,resource:this.zMap.createView()},
      ]});
    }
    // 只上传一次各类车体、船体、零件的本地顶点。运动期间只更新实例矩阵、颜色和透明度。
    geometry(geo) {
      let data=this.geos.get(geo);
      if (data) return data;
      const upload=(array,usage)=>{
        const b=this.device.createBuffer({size:(array.byteLength+3)&~3,usage,mappedAtCreation:true});
        new array.constructor(b.getMappedRange(),0,array.length).set(array); b.unmap();return b;
      };
      const pos=geo.attributes.position, normal=geo.attributes.normal, idx=geo.index;
      data={p:upload(pos.array,GPUBufferUsage.VERTEX),n:upload(normal.array,GPUBufferUsage.VERTEX),
        i:idx?upload(idx.array,GPUBufferUsage.INDEX):null, count:idx?idx.count:pos.count,
        format:idx?.array instanceof Uint32Array?'uint32':'uint16'};
      this.geos.set(geo,data);return data;
    }
    collect(group) {
      const A=this.V.actors, batches=[];
      let count=0;
      if (group?.visible) for (const p of A.pools.values()) if (p.group===group && p.used && p.mesh.visible) {
        batches.push({p,mode:p.mat===A.glow?3:p.mat===A.light?2:1,start:count}); count+=p.used;
      }
      if (!count) return batches;
      if (!this.instances || count*20>this.instances.length) {
        this.stream?.destroy();
        this.instances=new Float32Array(20*Math.max(256,2**Math.ceil(Math.log2(count))));
        this.stream=this.device.createBuffer({size:this.instances.byteLength,usage:GPUBufferUsage.VERTEX|GPUBufferUsage.COPY_DST});
      }
      const a=this.instances;
      for (const {p,start} of batches) {
        const m=p.mesh.instanceMatrix.array, c=p.mesh.instanceColor.array, fade=p.geo.attributes.actorFade.array;
        for (let j=0, k=start*20;j<p.used;j++,k+=20) {
          for (let i=0;i<16;i++) a[k+i]=m[j*16+i];
          a[k+16]=c[j*3];a[k+17]=c[j*3+1];a[k+18]=c[j*3+2];a[k+19]=fade[j];
        }
      }
      this.device.queue.writeBuffer(this.stream,0,a,0,count*20);
      return batches.sort((a,b)=>a.mode-b.mode);
    }
    // 只有绘制动态实例时才需要共享深度。
    present(batches) {
      const V=this.V, src=V.cv, d=this.device;
      this.resize(src.width,src.height);
      const copy=texture=>d.queue.copyExternalImageToTexture({source:src},{texture},this.size);
      copy(this.city);
      if (batches.length) { this.depth(this.w,this.h);copy(this.zMap); }
      const u=this.uniforms, hemi=V.hemi, sun=V.sun;
      V.pv.toArray(u,0);
      const light=(c,i,f)=>{ u[i]=c.r*f;u[i+1]=c.g*f;u[i+2]=c.b*f; };
      light(hemi.color,16,hemi.intensity/Math.PI);light(hemi.groundColor,20,hemi.intensity/Math.PI);
      light(sun.color,24,sun.intensity/Math.PI);u[27]=batches.length;
      this.dir.subVectors(sun.position,sun.target.position).normalize().toArray(u,28);
      u[31]=V.fog.far;V.fog.color.toArray(u,32);u[35]=V.fog.near;
      d.queue.writeBuffer(this.uniform,0,u);
      const draw=d.createCommandEncoder(), output=this.context.getCurrentTexture().createView();
      const pass=draw.beginRenderPass({
        colorAttachments:[{view:this.msView||output,resolveTarget:this.msView?output:undefined,loadOp:'clear',storeOp:this.msView?'discard':'store'}],
        depthStencilAttachment:{view:this.depthView,depthLoadOp:'clear',depthStoreOp:'discard',depthClearValue:1}
      });
      const pipes=this.pipes[this.samples];
      pass.setPipeline(pipes[0]);pass.setBindGroup(0,this.bind);
      pass.draw(3);
      this.calls=this.triangles=1;this.instanceCount=0;
      let last=0;
      for (const {p,mode,start} of batches) {
        const g=this.geometry(p.geo);
        if (mode!==last) { pass.setPipeline(pipes[mode]);pass.setVertexBuffer(2,this.stream);last=mode; }
        pass.setVertexBuffer(0,g.p);pass.setVertexBuffer(1,g.n);
        if (g.i) { pass.setIndexBuffer(g.i,g.format);pass.drawIndexed(g.count,p.used,0,0,start); }
        else pass.draw(g.count,p.used,0,start);
        this.calls++; this.triangles+=g.count/3*p.used;this.instanceCount+=p.used;
      }
      pass.end(); d.queue.submit([draw.finish()]);this.frames++;
      this.cv.style.width=src.style.width;this.cv.style.height=src.style.height;
      this.cv.style.display=V.shown?'block':'none';src.style.display='none';
    }
    fail(reason) {
      if (this.closed) return;
      console.warn('WebGPU 回退到 WebGL 2',reason);
      this.dispose();
    }
    releaseFrame() {
      for (const k of ['city','zMap','zBuffer','ms']) { this[k]?.destroy(); this[k]=null; }
    }
    dispose() {
      if (this.closed) return;
      this.closed=true;this.ready=false;
      this.cv?.remove();this.context?.unconfigure?.();
      this.V.cv.style.display=this.V.shown?'block':'none';
      this.releaseFrame();this.uniform?.destroy();this.stream?.destroy();
      for(const g of this.geos.values()){g.p.destroy();g.n.destroy();g.i?.destroy();}
      this.geos.clear();this.target?.dispose();this.pack?.geometry.dispose();this.pack?.material.dispose();
      this.device?.destroy();
    }
  }
  CM.GameGPU=GameGPU;
})(window.CM);
