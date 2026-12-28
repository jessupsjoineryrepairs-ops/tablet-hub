// The sun and the moon round the Earth, live: a globe with day and night where they really are, and New Zealand marked. Opened from the Sun and Moon boxes of the weather station.
// "Like a live astronomical view of the sun shining around the world, seeing New Zealand, where it's starting to get dark, and the same with the moon" (28 December 2026).
// Drawn by the graphics chip (WebGL), without a library. Sizes of Earth and Moon are true to each other; their distance, and the sun, are not (they wouldn't fit).
// Close up it is the North Island, with its real mountains, and the way the sun or the Moon goes over it as seen from home. ("Just the North Island, so we can see it a bit more accurately from where we live.")
// Pictures (public/globe): NASA's Blue Marble, Black Marble and clouds, and the Moon as mapped by Clementine; the land from the 8 m heights of Land Information New Zealand (CC BY 3.0 NZ), by way of the Terrain Tiles.
(function (root) {
  'use strict';
  var RAD = Math.PI / 180, sin = Math.sin, cos = Math.cos;
  function turn(d) { return ((d % 360) + 360) % 360; }
  function half(d) { d = turn(d); return d > 180 ? d - 360 : d; }
  function days(t) { return t / 86400000 - 10957.5; } // since noon on 1 January 2000
  function sidereal(d) { return turn(280.46061837 + 360.98564736629 * d); }
  // Ecliptic longitude and latitude -> what it stands above on Earth: { lat, lon }, and its longitude in the sky.
  function above(l, b, d) {
    var e = (23.439 - 0.0000004 * d) * RAD, sl = sin(l * RAD), y = sl * cos(e) - Math.tan(b * RAD) * sin(e);
    return { lat: Math.asin(sin(b * RAD) * cos(e) + cos(b * RAD) * sin(e) * sl) / RAD, lon: half(Math.atan2(y, cos(l * RAD)) / RAD - sidereal(d)), l: turn(l) };
  }
  // Good to a hundredth of a degree.
  function sunAt(t) { var d = days(t), g = (357.529 + 0.98560028 * d) * RAD; return above(280.459 + 0.98564736 * d + 1.915 * sin(g) + 0.02 * sin(2 * g), 0, d); }
  // Good to about a fifth of a degree: the biggest pulls on the Moon.
  function moonAt(t) {
    var d = days(t), L = 218.316 + 13.176396 * d, M = (134.963 + 13.064993 * d) * RAD, F = (93.272 + 13.22935 * d) * RAD, D = (297.85 + 12.190749 * d) * RAD, S = (357.529 + 0.98560028 * d) * RAD;
    var l = L + 6.289 * sin(M) + 1.274 * sin(2 * D - M) + 0.658 * sin(2 * D) + 0.214 * sin(2 * M) - 0.186 * sin(S) - 0.114 * sin(2 * F) + 0.059 * sin(2 * D - 2 * M) + 0.057 * sin(2 * D - S - M) + 0.053 * sin(2 * D + M) + 0.046 * sin(2 * D - S) - 0.041 * sin(S - M) - 0.035 * sin(D) - 0.03 * sin(S + M);
    var b = 5.128 * sin(F) + 0.281 * sin(M + F) + 0.278 * sin(M - F) + 0.173 * sin(2 * D - F) + 0.055 * sin(2 * D - M + F) + 0.046 * sin(2 * D - M - F);
    var r = above(l, b, d); r.par = 0.9508 + 0.0518 * cos(M) + 0.0095 * cos(2 * D - M) + 0.0078 * cos(2 * D); return r;
  }
  function vec(lat, lon) { var c = cos(lat * RAD); return [c * sin(lon * RAD), sin(lat * RAD), c * cos(lon * RAD)]; }
  function dot(a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }
  function cross(a, b) { return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; }
  function norm(a) { var n = Math.sqrt(dot(a, a)) || 1; return [a[0] / n, a[1] / n, a[2] / n]; }
  // How high it stands in the sky there, in degrees (the middle of its disc, as it is seen: air bends light, and the Moon is near).
  function height(at, lat, lon) { return Math.asin(Math.max(-1, Math.min(1, dot(vec(at.lat, at.lon), vec(lat, lon))))) / RAD; }
  // The next time it comes up and goes down there: { up: now?, rise, set } (rise or set is null when it doesn't in the next 26 hours).
  function next(which, t, lat, lon) {
    var f = function (x) { var a = which(x); return height(a, lat, lon) + (a.par ? 0.833 - a.par : 0.833); }, was = f(t), out = { up: was > 0, rise: null, set: null };
    for (var x = t; x < t + 26 * 3600000 && !(out.rise && out.set); x += 600000) {
      var v = f(x + 600000);
      if ((was > 0) !== (v > 0)) { var a = x, b = x + 600000; for (var i = 0; i < 12; i++) { var m = (a + b) / 2; if ((f(m) > 0) === (was > 0)) a = m; else b = m; } out[v > 0 ? 'rise' : 'set'] = out[v > 0 ? 'rise' : 'set'] || b; }
      was = v;
    }
    return out;
  }
  // Where to look from: New Zealand well in sight, and the sun or moon off to the side of it, not behind the Earth nor in the way.
  function viewFrom(nz, it) {
    var best = null, a = function (u, v) { return Math.acos(Math.max(-1, Math.min(1, dot(u, v)))) / RAD; }, sq = function (x) { return x > 0 ? x * x : 0; };
    for (var lat = -35; lat <= 20; lat += 5) for (var off = -75; off <= 75; off += 5) {
      var lon = 174 + off, v = vec(lat, lon), s = a(v, it), bad = sq(78 - s) + sq(s - 112) + 1.2 * sq(a(v, nz) - 32) + 0.05 * (lat + 15) * (lat + 15);
      if (!best || bad < best.bad - 0.01) best = { bad: bad, lat: lat, lon: half(lon) };
    }
    return { lat: best.lat, lon: best.lon };
  }
  // Where something in the sky (it: what it stands above) is as seen from the place at lat, lon: to the east, to the north, up.
  function seenFrom(it, lat, lon) { var v = vec(it.lat, it.lon), a = lat * RAD, o = lon * RAD; return [dot(v, [cos(o), 0, -sin(o)]), dot(v, [-sin(a) * sin(o), cos(a), -sin(a) * cos(o)]), dot(v, vec(lat, lon))]; }
  var API = { seenFrom: seenFrom, sunAt: sunAt, moonAt: moonAt, next: next, height: height, viewFrom: viewFrom, vec: vec };
  if (typeof module !== 'undefined' && module.exports) { module.exports = API; return; }

  var VS = 'attribute vec2 p;varying vec2 q;void main(){q=p;gl_Position=vec4(p,0.,1.);}';
  var FS = ['#ifdef GL_FRAGMENT_PRECISION_HIGH', 'precision highp float;', '#else', 'precision mediump float;', '#endif',
    'varying vec2 q;uniform vec2 R;uniform vec3 E,X,Y,Z,S,M;uniform float T,F,moonOn,drift,sunOn;uniform sampler2D day,night,cloud,moon;',
    'const float PI=3.14159265;const float MR=.2727;',
    'float h(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}',
    'float n(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h(i),h(i+vec2(1.,0.)),f.x),mix(h(i+vec2(0.,1.)),h(i+vec2(1.,1.)),f.x),f.y);}',
    'float fb(vec2 p){return n(p)*.55+n(p*2.1+3.)*.28+n(p*4.3+7.)*.17;}',
    'vec2 uv(vec3 v){return vec2(atan(v.x,v.z)/(2.*PI)+.5,.5-asin(clamp(v.y,-1.,1.))/PI);}',
    'float hit(vec3 o,vec3 d,float r){float b=dot(o,d),c=dot(o,o)-r*r,k=b*b-c;return k<0.?-1.:-b-sqrt(k);}',
    'void main(){',
    ' vec2 a=q*R/min(R.x,R.y);vec3 d=normalize(X*a.x*F+Y*a.y*F-Z),c=vec3(0.);',
    // stars
    ' vec3 g=d*38.,gi=floor(g);vec2 si=gi.xy+gi.z*vec2(17.3,41.7);float sh=h(si);vec3 so=fract(g)-.5-.5*(vec3(h(si+3.1),h(si+8.7),h(si+5.3))-.5);',
    ' c+=vec3(.8,.87,1.)*step(.55,sh)*smoothstep(.11,.0,length(so))*(.35+.65*h(si+1.7))*(.8+.2*sin(T*(1.+3.*sh)+sh*40.));c+=vec3(.012,.016,.035);',
    // the sun: a boiling disc, its glow and rays
    ' float te=hit(E,d,1.);vec3 sv=S*2.9-E;float sl=length(sv);vec3 sd=sv/sl;float ca=dot(d,sd),an=acos(clamp(ca,-1.,1.)),sr=.30/sl;',
    ' vec3 bg=c;if(ca>0.&&sunOn>0.&&(te<0.||te>sl)){vec3 u=normalize(cross(vec3(0.,1.,0.),sd)),w=cross(sd,u);vec2 sq=vec2(dot(d,u),dot(d,w))/sr;float r=length(sq),th=atan(sq.y,sq.x);',
    '  if(r<1.){float b=sqrt(1.-r*r);vec2 su=sq/(1.+b);float gr=fb(su*7.+T*.10)+.5*fb(su*17.-T*.17);c=mix(vec3(1.,.42,.05),vec3(1.,.93,.62),clamp(gr*.95-.12+.35*b,0.,1.))*(.72+.5*b);}',
    '  float ry=.65+.35*fb(vec2(th*2.6+T*.05,T*.12-r*.35))+.18*sin(th*9.+T*.3);float gl=exp(-max(r-1.,0.)*1.5)*1.05*ry+.20/(1.+r*r*.12)*step(0.,r);c+=vec3(1.,.62,.22)*gl*smoothstep(.93,1.06,r)+vec3(1.,.8,.5)*.05/(1.+r*.25);c=mix(bg,c,sunOn);}',
    // the moon, lit by the same sun; the same side of it always looks at the Earth
    ' if(moonOn>.5){vec3 me=E-M;float tm=hit(me,d,MR);if(tm>0.&&(te<0.||tm<te)){vec3 p=(me+d*tm)/MR,f=normalize(-M),e=normalize(cross(vec3(0.,1.,0.),f)),t2=cross(f,e);vec3 l=vec3(dot(p,e),dot(p,t2),dot(p,f));',
    '   float li=max(dot(p,S),0.);c=texture2D(moon,uv(l)).rgb*vec3(1.08,1.05,1.)*(li*1.35+.035);te=-1.;}',
    '  else{vec3 mm=normalize(M-E);float ma=acos(clamp(dot(d,mm),-1.,1.))/(MR/length(M-E));if(te<0.)c+=vec3(.55,.65,.9)*.10*exp(-max(ma-1.,0.)*1.6);}}',
    // the Earth
    ' if(te>0.&&!(moonOn>.5&&hit(E-M,d,MR)>0.&&hit(E-M,d,MR)<te)){vec3 p=E+d*te;vec2 m=uv(p);float s=dot(p,S),dl=smoothstep(-.16,.12,s);',
    '  vec3 dc=texture2D(day,m).rgb;dc=pow(dc,vec3(.82))*1.12;float sea=smoothstep(.02,.16,dc.b-dc.r);vec3 nc=texture2D(night,m).rgb;float ci=smoothstep(.10,.55,nc.r-nc.b*.55);',
    '  float cl=texture2D(cloud,vec2(m.x+drift,m.y)).r;cl=smoothstep(.12,.9,cl)*(.12+.88*smoothstep(.006,.035,1.-dot(p,vec3(.0789,-.6561,-.7506))));float hs=texture2D(cloud,vec2(m.x+drift-.0025*sign(dot(cross(vec3(0.,1.,0.),p),S)),m.y)).r;',
    '  vec3 lt=dc*(.30+.85*max(s,0.))*(1.-.30*hs*dl);vec3 hv=normalize(S-d);lt+=vec3(1.,.86,.62)*sea*(1.-cl)*pow(max(dot(p,hv),0.),70.)*.75*step(0.,s);',
    '  vec3 dk=dc*vec3(.06,.09,.19)+vec3(1.,.72,.36)*ci*1.7*(1.-cl*.7)*smoothstep(-.01,-.13,s);vec3 cc=mix(vec3(.05,.065,.11),vec3(1.02)*(.34+.72*max(s,0.)),dl);',
    '  vec3 e=mix(dk,lt,dl);e=mix(e,cc,cl*mix(.35,.88,dl));e+=(dc*.8+.04)*vec3(1.,.42,.16)*.24*smoothstep(-.12,-.005,s)*smoothstep(.18,.0,s);float hz=(s+.0145)/.0035;e+=vec3(1.,.66,.34)*.14*exp(-hz*hz);',
    '  float rim=pow(1.-max(dot(p,-d),0.),2.6);e+=mix(vec3(.02,.05,.16),vec3(.28,.58,1.),smoothstep(-.25,.35,s))*rim*1.05;c=mix(e,c,ca>0.&&te>sl&&an<sr?sunOn:0.);}',
    ' else if(te<0.){float b=dot(E,d),mi=sqrt(max(dot(E,E)-b*b,0.));if(b<0.){vec3 p=normalize(E-d*b);float s=dot(p,S);c+=mix(vec3(.01,.03,.10),mix(vec3(1.,.45,.2),vec3(.30,.60,1.),smoothstep(0.,.35,s)),smoothstep(-.35,.15,s))*exp(-(mi-1.)*17.)*.85*step(1.,mi);}}',
    ' c+=(h(gl_FragCoord.xy+T)-.5)/200.;gl_FragColor=vec4(c,1.);}'].join('\n');

  // ---- The North Island ----
  // The piece of the map, and where a place is on it: x to the east, y to the north, in 100 km.
  var W0 = 172.3, E0 = 178.9, WIDE = 5.79, merc = function (lat) { return Math.log(Math.tan((45 + lat / 2) * RAD)) / RAD; }, MN = merc(-34.2), MS = merc(-41.9), TALL = WIDE * (MN - MS) / (E0 - W0);
  function spot(lat, lon) { return [((lon - W0) / (E0 - W0) - 0.5) * WIDE, ((merc(lat) - MS) / (MN - MS) - 0.5) * TALL, 0]; }
  // [lat, lon, how bright at night, name, from which zoom the name shows]
  var TOWNS = [[-36.86, 174.76, 1, 'Auckland', 1], [-41.29, 174.78, 0.7, 'Wellington', 1], [-37.79, 175.28, 0.6, 'Hamilton', 1.7], [-37.69, 176.17, 0.6, 'Tauranga', 2.6], [-40.36, 175.61, 0.45, 'Palmerston North', 1.7], [-39.49, 176.9, 0.5, 'Napier', 1.5],
    [-39.06, 174.08, 0.4, 'New Plymouth', 1.5], [-38.14, 176.25, 0.4, 'Rotorua', 2], [-38.66, 178.02, 0.35, 'Gisborne', 1.5], [-35.73, 174.32, 0.4, 'Whangārei', 1.5], [-39.93, 175.05, 0.35, 'Whanganui', 2], [-38.69, 176.07, 0.3, 'Taupō', 1.7], [-41.12, 175.07, 0.4], [-37.95, 176.99, 0.25, 'Whakatāne', 2.6],
    [-37.81, 175.77, 0.16, 'Matamata', 2.6], [-37.64, 176.19, 0.3, 'Mount Maunganui', 5], [-37.785, 176.325, 0.2, 'Te Puke', 4], [-37.553, 175.916, 0.14, 'Katikati', 3.5], [-37.392, 175.84, 0.14, 'Waihī', 3], [-37.138, 175.54, 0.18, 'Thames', 2.6], [-36.833, 175.7, 0.16, 'Whitianga', 2], [-37.541, 175.711, 0.12, 'Te Aroha', 4], [-37.888, 175.468, 0.2, 'Cambridge', 3.5], [-38.05, 175.78, 0.12, 'Putāruru', 4],
    // down the east coast
    [-37.21, 175.872, 0.12, 'Whangamatā', 2.6], [-37.41, 175.94, 0.08, 'Waihī Beach', 5], [-37.7, 176.283, 0.25, 'Pāpāmoa', 5], [-37.757, 176.455, 0.08, 'Maketū', 4], [-37.965, 177.04, 0.1, 'Ōhope', 5], [-38.005, 177.287, 0.14, 'Ōpōtiki', 2], [-37.74, 177.68, 0.06, 'Te Kaha', 2.6], [-37.63, 178.37, 0.08, 'Te Araroa', 1.7],
    [-37.89, 178.32, 0.08, 'Ruatōria', 2.6], [-38.37, 178.3, 0.08, 'Tolaga Bay', 2], [-39.04, 177.42, 0.12, 'Wairoa', 1.7], [-39.64, 176.84, 0.4, 'Hastings', 2.6], [-40.3, 176.63, 0.06, 'Pōrangahau', 2], [-40.9, 176.22, 0.06, 'Castlepoint', 1.7],
    // further off, for when it's zoomed out
    [-43.53, 172.64, 0.7, 'Christchurch', 0], [-45.87, 170.5, 0.5, 'Dunedin', 0], [-41.27, 173.28, 0.4, 'Nelson', 0.6], [-46.41, 168.35, 0.4, 'Invercargill', 0], [-45.03, 168.66, 0.3, 'Queenstown', 0.6], [-42.45, 171.21, 0.2, 'Greymouth', 0.6], [-43.95, 183.45, 0.1, 'Chatham Islands', 0],
    [-33.87, 151.21, 1, 'Sydney', 0], [-27.47, 153.03, 0.9, 'Brisbane', 0], [-37.81, 144.96, 1, 'Melbourne', 0], [-42.88, 147.33, 0.4, 'Hobart', 0], [-29.04, 167.95, 0.1, 'Norfolk Island', 0], [-22.27, 166.45, 0.4, 'Nouméa', 0], [-18.14, 178.44, 0.5, 'Suva', 0], [-21.14, 184.8, 0.2, 'Tonga', 0], [-13.83, 188.23, 0.2, 'Samoa', 0], [-21.21, 200.22, 0.2, 'Rarotonga', 0]];
  // Around home there is a finer picture (public/globe/bay-*.jpg): where it lies on the big one, in shares of its width and height.
  var SEA = { W: 138, E: 214, N: -10, S: -60 }; // the ocean round it (sea-*.jpg)
  var BAY = [(175.5 - W0) / (E0 - W0), (MN - merc(-37.15)) / (MN - MS), 1.4 / (E0 - W0), (merc(-37.15) - merc(-38.25)) / (MN - MS)];
  var NV = 'attribute vec2 a;attribute float z;varying vec2 u;varying vec3 w;uniform vec3 P,X,Y,Z;uniform vec2 V,K,O;void main(){u=a;w=vec3((a.x-.5)*K.x+O.x,(.5-a.y)*K.y+O.y,z*z*.30);vec3 q=w-P;float c=dot(q,Z);gl_Position=vec4(dot(q,X)/V.x,dot(q,Y)/V.y,c*1.0005-.6,c);}';
  var NF = ['#ifdef GL_FRAGMENT_PRECISION_HIGH', 'precision highp float;', '#else', 'precision mediump float;', '#endif', 'varying vec2 u;varying vec3 w;uniform vec3 P,S,M,bg;uniform float lit,T,fine,thin;uniform float wideMap;uniform vec4 B,A;uniform vec4 G;uniform float lamps;uniform sampler2D land,form,bayL,bayF,town;',
    'vec3 loc(vec3 s,float a,float o){return vec3(dot(s,vec3(cos(o),0.,-sin(o))),dot(s,vec3(-sin(a)*sin(o),cos(a),-sin(a)*cos(o))),dot(s,vec3(cos(a)*sin(o),sin(a),cos(a)*cos(o))));}',
    'void main(){float o=radians(A.x+u.x*A.y),mr=radians(mix(A.z,A.w,u.y)),a=2.*atan(exp(mr))-1.5707963;vec3 c=texture2D(land,u).rgb,f=texture2D(form,u).rgb;vec2 bv=(u-B.xy)/B.zw,bq=abs(bv-.5)*2.;if(fine>.5&&bq.x<1.&&bq.y<1.){float bm=smoothstep(1.,.9,max(bq.x,bq.y));vec3 bf=texture2D(bayF,bv).rgb;vec3 bs=mix(c,vec3(.13,.40,.58),smoothstep(.2,.7,f.z));c=mix(c,mix(bs,texture2D(bayL,bv).rgb,smoothstep(.3,.7,bf.z)),bm);f=mix(f,bf,bm);}vec2 g=(f.xy-.5)*2.;vec3 n=normalize(vec3(g,sqrt(max(.05,1.-dot(g,g)))));float ld=smoothstep(.35,.65,f.z);',
    ' vec3 L=loc(S,a,o),D=loc(M,a,o),e=normalize(P-w);float up=L.z+.0085+.0085*sqrt(w.z*10.);', // from a mountain you see over the edge: the sun gets there first
    ' float sun=smoothstep(-.002,.022,up),sky=pow(smoothstep(-.31,.14,L.z),2.6);vec3 sc=mix(vec3(1.25,.50,.20),vec3(1.15,1.06,.94),smoothstep(0.,.32,up));vec3 l3=normalize(vec3(L.xy,max(L.z,mix(.42,.07,wideMap)*smoothstep(-.02,.04,up))+.03));',
    ' float wv=.02*min(1.,.0022/thin);n=mix(normalize(vec3(sin(w.x*70.+T)*wv,sin(w.y*83.-T*1.2)*wv,1.)),n,ld);vec3 k=c*(vec3(.36,.45,.62)*sky*mix(.55,1.05,wideMap)+vec3(.075,.10,.18));k+=c*sc*sun*max(dot(n,l3),0.)*(.80+1.1*smoothstep(.30,.0,up));',
    ' k+=c*vec3(.30,.38,.55)*lit*.55*(1.-sky)*smoothstep(-.02,.15,D.z)*max(dot(n,D),0.);',
    ' vec3 r=reflect(-e,n);k+=(1.-ld)*(sc*sun*pow(max(dot(r,l3),0.),90.)*.8+vec3(.6,.7,.9)*lit*(1.-sky)*step(0.,D.z)*pow(max(dot(r,D),0.),70.)*.5);',
    ' k+=(c*.7+.03)*vec3(1.,.42,.16)*.20*smoothstep(-.10,-.005,L.z)*smoothstep(.16,.0,L.z);float hz=(L.z+.01454)/thin;k+=vec3(1.,.66,.34)*.16*exp(-hz*hz*14.);if(lamps>.5){vec2 tq=vec2((A.x+u.x*A.y-G.x)/G.y,(mr-G.z)/(G.w-G.z));float tl=texture2D(town,tq).r*step(0.,min(tq.x,tq.y))*step(max(tq.x,tq.y),1.);k+=(vec3(1.,.60,.26)*tl+vec3(1.,.85,.62)*tl*tl*.8)*1.25*smoothstep(-.01,-.13,L.z);}vec2 q=abs(u-.5)*2.;float ed=mix(smoothstep(.55,1.,length(q*vec2(.92,1.))),max(smoothstep(.93,1.,q.x),smoothstep(.93,1.,q.y)),ld);k=pow(k,vec3(.88));if(wideMap>.5)gl_FragColor=vec4(mix(k,bg,smoothstep(.72,1.,length(q))),1.);else gl_FragColor=vec4(k,1.-ed);}'].join('\n');
  // How the Moon looks tonight: its map on a ball, lit from the side the sun is on. e: how far it is from the sun in the sky; way: to which side on the screen.
  function moonFace(map, e, way) {
    var N = 120, c = document.createElement('canvas'); c.width = c.height = N; var x = c.getContext('2d'), o = x.createImageData(N, N), lx = Math.abs(sin(e)) * cos(way), ly = Math.abs(sin(e)) * sin(way), lz = -cos(e);
    for (var j = 0; j < N; j++) for (var i = 0; i < N; i++) {
      var u = (i + 0.5) / N * 2 - 1, v = (j + 0.5) / N * 2 - 1, r = u * u + v * v; if (r > 1) continue;
      var z = Math.sqrt(1 - r), lo = Math.atan2(-u, z), la = Math.asin(v), p = (Math.min(map.height - 1, Math.floor((0.5 - la / Math.PI) * map.height)) * map.width + Math.floor((lo / 2 / Math.PI + 0.5) * map.width) % map.width) * 4; // (upside down, as it is from down here)
      var b = Math.max(0, u * lx + v * ly + z * lz), q = (j * N + i) * 4, k = Math.min(1.5, Math.pow(b, 0.6) * 1.5) + 0.07; o.data[q] = map.data[p] * k * 1.05; o.data[q + 1] = map.data[p + 1] * k * 1.03; o.data[q + 2] = map.data[p + 2] * k; o.data[q + 3] = Math.min(255, (1 - Math.sqrt(r)) * N * 130);
    }
    x.putImageData(o, 0, 0); return c;
  }
  function pixels(img) { var c = document.createElement('canvas'); c.width = img.width; c.height = img.height; var x = c.getContext('2d'); x.drawImage(img, 0, 0); return x.getImageData(0, 0, c.width, c.height); }

  var now = null;
  function close() { if (now) { now.end(); now = null; } }
  function hm(t) { return new Date(t).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }).replace(/\s?([ap])\.?m\.?/i, function (x, y) { return ' ' + y.toLowerCase() + 'm'; }); }
  // kind: 'sun' or 'moon'; at: { lat, lon } of home; open(): is the page this belongs to still there?
  function show(kind, at, open) {
    close(); at = at && at.lat != null ? at : { lat: -41, lon: 174 };
    var box = document.createElement('div'); box.className = 'globe';
    box.innerHTML = '<canvas></canvas><canvas class="globe-o"></canvas><button class="globe-x" aria-label="Close">×</button><div class="globe-t"><b></b><span></span></div><i class="globe-nz"><em>New Zealand</em></i>' +
      '<div class="globe-h">One finger moves the map. Two fingers up or down tilt it, twist to turn it.</div><div class="globe-z"><button data-z="1" aria-label="Closer">+</button><button data-z="-1" aria-label="Further off">−</button><button data-z="0">All</button></div><div class="globe-b"><div class="globe-w"></div><div><button data-g="sun">Sun</button><button data-g="moon">Moon</button><s></s><button data-g="near">North Island</button><button data-g="far">Earth</button><s></s><button data-g="live">Live</button><button data-g="day">▶ Play a day</button></div></div><small class="globe-c">Land: LINZ, CC BY 3.0 NZ · Lights: NASA</small>';
    document.body.appendChild(box);
    ['click', 'pointerdown', 'touchstart'].forEach(function (k) { box.addEventListener(k, function (e) { e.stopPropagation(); }); }); // not a tap beside the weather window
    var cv = box.querySelector('canvas'), pin = box.querySelector('.globe-nz'), gl = cv.getContext('webgl', { antialias: false, alpha: false, powerPreference: 'high-performance' }), on = true, raf = 0, U = {};
    var nz = vec(-41, 174), offset = 0, playing = false, last = 0, drawn = 0, cam = null, goal = null, free = 0, wordsAt = 0, wide = 1, words = { t: 0 }, pull = null;
    now = { end: function () { on = false; cancelAnimationFrame(raf); if (box.parentNode) box.parentNode.removeChild(box); var x = gl && gl.getExtension('WEBGL_lose_context'); if (x) x.loseContext(); } };
    box.querySelector('.globe-x').onclick = close;
    if (!gl) { box.querySelector('.globe-w').textContent = 'This screen can\'t draw the globe.'; return; }
    function part(type, src) { var s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) console.log('[globe] ' + gl.getShaderInfoLog(s)); return s; }
    function program(v, f, names) { var p = gl.createProgram(), u = {}; gl.attachShader(p, part(gl.VERTEX_SHADER, v)); gl.attachShader(p, part(gl.FRAGMENT_SHADER, f)); gl.bindAttribLocation(p, 0, v === VS ? 'p' : 'a'); if (v !== VS) gl.bindAttribLocation(p, 1, 'z'); gl.linkProgram(p); gl.useProgram(p); names.forEach(function (k) { u[k] = gl.getUniformLocation(p, k); }); return { p: p, u: u }; }
    var near = true, zoom = 1, pan = [0, 0], globe = null, land = null, over = box.querySelector('.globe-o'), ox = over.getContext('2d'), face = null, moonMap = null, spin = 0, tip = 34;
    function picture(slot, name, done) {
      var img = new Image(); img.onload = function () {
        if (!on) return; var tex = null; if (slot >= 0) { gl.activeTexture(gl.TEXTURE0 + slot); gl.bindTexture(gl.TEXTURE_2D, tex = gl.createTexture()); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, img); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); var w = slot < 4 ? gl.REPEAT : gl.CLAMP_TO_EDGE; gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, w); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
          if (slot >= 4) { gl.generateMipmap(gl.TEXTURE_2D); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); } }
        done(img, tex);
      }; img.onerror = function () { box.querySelector('.globe-w').textContent = 'The pictures didn\'t load. Close this and try again.'; }; img.src = '/globe/' + name;
    }
    function needGlobe() {
      if (globe) return; globe = program(VS, FS, ['R', 'E', 'X', 'Y', 'Z', 'S', 'M', 'T', 'F', 'moonOn', 'drift', 'sunOn', 'day', 'night', 'cloud', 'moon']); globe.ready = 0; U = globe.u;
      globe.tri = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, globe.tri); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
      [['day', 'day'], ['night', 'night'], ['cloud', 'clouds'], ['moon', 'moon']].forEach(function (x, i) { gl.uniform1i(U[x[0]], i); picture(i, x[1] + '.jpg', function () { globe.ready++; }); });
    }
    function needLand() {
      land = program(NV, NF, ['P', 'X', 'Y', 'Z', 'V', 'K', 'S', 'M', 'bg', 'lit', 'T', 'land', 'form', 'fine', 'thin', 'B', 'bayL', 'bayF', 'A', 'O', 'wideMap', 'G', 'lamps', 'town']); land.ready = 0; land.fine = 0; gl.uniform1i(land.u.bayL, 6); gl.uniform1i(land.u.bayF, 7); gl.uniform4f(land.u.B, BAY[0], BAY[1], BAY[2], BAY[3]); gl.uniform1i(land.u.land, 4); gl.uniform1i(land.u.form, 5);
      var got = function () { land.ready++; }; [[4, 'ni-land'], [5, 'ni-form'], [4, 'sea-land'], [5, 'sea-form']].forEach(function (x) { picture(x[0], x[1] + '.jpg', function (i, tex) { land[x[1]] = tex; got(); }); });
      if (gl.getParameter(gl.MAX_TEXTURE_IMAGE_UNITS) > 8) { gl.uniform1i(land.u.town, 8); picture(8, 'sea-night.jpg', function () { land.lamps = 1; }); } else gl.uniform1i(land.u.town, 4); // the lights as satellites see them
      land.flat = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, land.flat); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0, 1, 1, 0]), gl.STATIC_DRAW); picture(-1, 'moon.jpg', function (i) { moonMap = pixels(i); got(); });
      picture(-1, 'ni-high.png', function (img) {
        var d = pixels(img), w = d.width, h = d.height, v = new Float32Array(w * h * 3), ix = new Uint16Array((w - 1) * (h - 1) * 6), n = 0, i, j;
        for (j = 0; j < h; j++) for (i = 0; i < w; i++) { v[n++] = i / (w - 1); v[n++] = j / (h - 1); v[n++] = d.data[(j * w + i) * 4] / 255; }
        for (n = 0, j = 0; j < h - 1; j++) for (i = 0; i < w - 1; i++) { var q = j * w + i; ix[n++] = q; ix[n++] = q + w; ix[n++] = q + 1; ix[n++] = q + 1; ix[n++] = q + w; ix[n++] = q + w + 1; }
        land.v = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, land.v); gl.bufferData(gl.ARRAY_BUFFER, v, gl.STATIC_DRAW); land.i = gl.createBuffer(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, land.i); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, ix, gl.STATIC_DRAW); land.n = n; got();
      });
    }
    // The finer picture round home, fetched the first time somebody zooms in.
    function needBay() { if (land.bay) return; land.bay = true; var got = function () { land.fine += 0.5; }; picture(6, 'bay-land.jpg', got); picture(7, 'bay-form.jpg', got); }
    // Closer or further off, keeping what is under x, y (from the middle of the screen) where it is.
    function zoomTo(k, x, y) {
      var was = zoom; zoom = Math.max(near ? 0.2 : 0.6, Math.min(near ? 9 : 3, k)); if (near && zoom > 1.6) { needBay(); if (!needBay.told) { needBay.told = true; var tl = box.querySelector('.globe-h'); tl.classList.add('on'); setTimeout(function () { tl.classList.remove('on'); }, 7000); } }
      if (near) { shift(-(x || 0) * (zoom / was - 1), -(y || 0) * (zoom / was - 1)); if (zoom <= 1) pan = [pan[0] * 0.8, pan[1] * 0.8]; } mark();
    }
    // The map goes along with the finger.
    function shift(dx, dy) {
      var W = box.clientWidth, H = box.clientHeight, k = 2 * (H > W ? 0.24 : 0.222) * 20 / Math.min(W, H) / zoom, a = spin * RAD, x = -dx * k, y = dy * k / Math.max(0.35, sin(tip * RAD));
      pan = [Math.max(-3.2, Math.min(3.2, pan[0] + x * cos(a) + y * sin(a))), Math.max(-4, Math.min(4, pan[1] - x * sin(a) + y * cos(a)))];
    }
    // Home, and the round of the horizon about it.
    var home = spot(at.lat, at.lon), DOME = 4.3; if (Math.abs(home[0]) > WIDE / 2 || Math.abs(home[1]) > TALL / 2) { at = { lat: -37.7, lon: 176.2 }; home = spot(at.lat, at.lon); }
    function drawLand(ts, t, s, m, S, Mv) {
      var W = box.clientWidth, H = box.clientHeight, mn = Math.min(W, H), tall = H > W, F = (tall ? 0.24 : 0.222) / Math.max(1, zoom), D = 20 / Math.min(1, zoom), zi = 1 - 1 / Math.max(1, zoom), a = spin * RAD, p = tip * RAD, look = [home[0] * (0.75 + 0.25 * zi) + pan[0], home[1] - 0.9 * (1 - zi) + pan[1], (tall ? 0.3 : 0.72) * (1 - zi)];
      var P = [look[0] - sin(a) * cos(p) * D, look[1] - cos(a) * cos(p) * D, look[2] + sin(p) * D], z = norm([look[0] - P[0], look[1] - P[1], look[2] - P[2]]), x = [cos(a), -sin(a), 0], y = cross(x, z), u = land.u;
      var put = function (q) { var r = [q[0] - P[0], q[1] - P[1], q[2] - P[2]], c = dot(r, z); return [W / 2 + dot(r, x) / c / F * mn / 2, H / 2 - dot(r, y) / c / F * mn / 2]; };
      var sl = seenFrom(s, at.lat, at.lon), ml = seenFrom(m, at.lat, at.lon), day = Math.max(0, Math.min(1, (sl[2] + 0.12) / 0.3)), glow = Math.max(0, 1 - Math.abs(sl[2] - 0.01) / 0.13), lit = (1 - cos((m.l - s.l) * RAD)) / 2;
      var bg = [0.012 + 0.05 * day + 0.07 * glow, 0.018 + 0.11 * day + 0.025 * glow, 0.05 + 0.23 * day];
      gl.useProgram(land.p); gl.enable(gl.DEPTH_TEST); gl.clearColor(bg[0], bg[1], bg[2], 1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      [['P', P], ['X', x], ['Y', y], ['Z', z], ['S', S], ['M', Mv], ['bg', bg]].forEach(function (k) { gl.uniform3f(u[k[0]], k[1][0], k[1][1], k[1][2]); });
      gl.uniform2f(u.V, F * W / mn, F * H / mn); gl.uniform1f(u.lit, lit); gl.uniform1f(u.lamps, land.lamps ? 1 : 0); gl.uniform4f(u.G, SEA.W, SEA.E - SEA.W, merc(SEA.N) * RAD, merc(SEA.S) * RAD); gl.uniform1f(u.thin, 0.0022 / Math.sqrt(zoom) / Math.sqrt(zoom)); gl.uniform1f(u.T, (ts / 1000) % 1000); gl.enableVertexAttribArray(0); gl.enableVertexAttribArray(1);
      var sheet = function (name, buf, o) { // one of the two maps: the ocean, or the island on top of it
        var tl = spot(o.N, o.W), br = spot(o.S, o.E); gl.uniform4f(u.A, o.W, o.E - o.W, merc(o.N), merc(o.S)); gl.uniform2f(u.K, br[0] - tl[0], tl[1] - br[1]); gl.uniform2f(u.O, (tl[0] + br[0]) / 2, (tl[1] + br[1]) / 2);
        gl.activeTexture(gl.TEXTURE4); gl.bindTexture(gl.TEXTURE_2D, land[name + '-land']); gl.activeTexture(gl.TEXTURE5); gl.bindTexture(gl.TEXTURE_2D, land[name + '-form']); gl.bindBuffer(gl.ARRAY_BUFFER, buf); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 12, 0); gl.vertexAttribPointer(1, 1, gl.FLOAT, false, 12, 8);
      };
      sheet('sea', land.flat, SEA); gl.uniform1f(u.wideMap, 1); gl.uniform1f(u.fine, 0); gl.depthMask(false); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); gl.depthMask(true);
      sheet('ni', land.v, { W: W0, E: E0, N: -34.2, S: -41.9 }); gl.uniform1f(u.wideMap, 0); gl.uniform1f(u.fine, land.fine >= 1 ? 1 : 0); gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, land.i); gl.drawElements(gl.TRIANGLES, land.n, gl.UNSIGNED_SHORT, 0); gl.disable(gl.BLEND);
      // On top of it: the horizon, the way over, and the sun or moon itself.
      var k = Math.min(window.devicePixelRatio || 1, 2); if (over.width !== Math.round(W * k) || over.height !== Math.round(H * k)) { over.width = Math.round(W * k); over.height = Math.round(H * k); } ox.setTransform(k, 0, 0, k, 0, 0); ox.clearRect(0, 0, W, H);
      var hq = put(home), dusk = Math.abs(sl[2] + 0.0145) < 0.14 / Math.min(1, zoom), big = tall ? 0.72 : 1, skyOn = zoom > 0.55, up = function (v) { return !skyOn ? [-9999, -9999] : put([home[0] + v[0] * DOME, home[1] + v[1] * DOME, v[2] * DOME]); }, i, q, taken = [], text = function (w, q, size, al, free) { ox.font = '700 ' + size + 'px Inter, sans-serif'; ox.textAlign = al || 'center'; if (free) { var wd = ox.measureText(w).width, l = al === 'right' ? q[0] - wd : al === 'left' ? q[0] : q[0] - wd / 2, b = [l - 4, q[1] - size * 0.7, l + wd + 4, q[1] + size * 0.7]; if (taken.some(function (o) { return b[0] < o[2] && b[2] > o[0] && b[1] < o[3] && b[3] > o[1]; })) return; taken.push(b); } ox.textBaseline = 'middle'; ox.shadowColor = '#000'; ox.shadowBlur = 5; ox.fillText(w, q[0], q[1]); ox.shadowBlur = 0; };
      // Each town's own lights: on once it's dark there. Far out the satellite picture has them already.
      ox.globalCompositeOperation = 'lighter'; TOWNS.forEach(function (c) {
        var dark = Math.max(0, Math.min(1, (-1 - height(s, c[0], c[1])) / 6)); if (!dark) return; dark *= land.lamps ? Math.max(0.12, Math.min(0.6, zoom * 0.55)) : 0.9;
        var q = put(spot(c[0], c[1])), r = (land.lamps ? 11 : 16) * c[2] * big * Math.sqrt(Math.max(0.5, zoom)) + 2, g = ox.createRadialGradient(q[0], q[1], 0, q[0], q[1], r); g.addColorStop(0, 'rgba(255,226,170,' + dark + ')'); g.addColorStop(0.3, 'rgba(255,180,90,' + 0.4 * dark + ')'); g.addColorStop(1, 'rgba(255,150,60,0)'); ox.fillStyle = g; ox.fillRect(q[0] - r, q[1] - r, 2 * r, 2 * r);
      }); ox.globalCompositeOperation = 'source-over';
      ox.lineWidth = 1.5; ox.strokeStyle = 'rgba(200,215,255,.30)'; ox.beginPath(); for (i = 0; i <= 72; i++) { q = up([sin(i * 5 * RAD), cos(i * 5 * RAD), 0]); if (i) ox.lineTo(q[0], q[1]); else ox.moveTo(q[0], q[1]); } ox.stroke();
      ox.fillStyle = 'rgba(225,233,255,.85)'; [['N', 0], ['E', 90], ['S', 180], ['W', 270]].forEach(function (c) { text(c[0], up([sin(c[1] * RAD) * 1.07, cos(c[1] * RAD) * 1.07, 0]), 16 * big); });
      taken.push([hq[0] - 8, hq[1] - 11, hq[0] + 150 * big, hq[1] + 11]);
      if (dusk) { var e = edge(s); if (e) { var eq = put(e); if (eq[0] > 60 && eq[0] < W - 60 && eq[1] > 90 && eq[1] < H - 130) { ox.fillStyle = '#ffd9a0'; text(sl[0] > 0 ? 'The sun is coming up here' : 'The sun is setting here', [eq[0], eq[1] - 12], 14 * big + 1, 'center', true); } } }
      ox.fillStyle = 'rgba(255,255,255,.8)'; TOWNS.forEach(function (c) {
        if (!c[3] || zoom < c[4]) return; var p = spot(c[0], c[1]), q = put(p); if (Math.hypot(q[0] - hq[0], q[1] - hq[1]) < 34) return; // (home's own name is there)
        // At what time it goes down there, or comes up.
        if (q[0] < 0 || q[0] > W || q[1] < 60 || q[1] > H) return; text(c[3] + '  ' + townTime(c, t), [q[0] - 9, q[1]], 13 * big + 1, 'right', true);
      });
      // The way over: worked out for a day around now, and again when that has gone by.
      var which = kind === 'sun' ? sunAt : moonAt, tone = kind === 'sun' ? '255,196,84' : '205,220,255', lp = land.path;
      if (!lp || lp.kind !== kind || t < lp.from || t > lp.till) {
        var span = 12.4 * 3600000, mid = t, best = -2, w; for (w = t - span; w <= t + span; w += 900000) { q = seenFrom(which(w), at.lat, at.lon)[2]; if (q > best) { best = q; mid = w; } }
        if (seenFrom(which(t), at.lat, at.lon)[2] < 0 && mid < t) mid += (kind === 'sun' ? 24 : 24.84) * 3600000; // it's down: the way it will go next
        lp = land.path = { kind: kind, from: t - 1, till: mid + span, list: [], hours: [] }; if (mid - span > t) lp.till = mid + span; for (w = mid - span; w <= mid + span; w += 600000) lp.list.push({ t: w, v: seenFrom(which(w), at.lat, at.lon) });
        for (w = Math.ceil((mid - span) / 3600000) * 3600000; w <= mid + span; w += 3600000) lp.hours.push({ t: w, v: seenFrom(which(w), at.lat, at.lon) });
      }
      if (lp.list.length && t > lp.from) { var pen = false; ox.lineWidth = 2.5 * big; ox.strokeStyle = 'rgba(' + tone + ',.55)'; ox.setLineDash([7, 6]); ox.beginPath(); lp.list.forEach(function (e) { if (e.v[2] < 0) { pen = false; return; } var q = up(e.v); if (pen) ox.lineTo(q[0], q[1]); else ox.moveTo(q[0], q[1]); pen = true; }); ox.stroke(); ox.setLineDash([]); }
      var v = kind === 'sun' ? sl : ml, me = up(v); ox.fillStyle = 'rgba(' + tone + ',.95)';
      lp.hours.forEach(function (e) { if (e.v[2] < 0.02) return; var q = up(e.v), h = new Date(e.t).getHours(), main = h % 3 === 0; ox.beginPath(); ox.arc(q[0], q[1], (main ? 4 : 2.2) * big, 0, 7); ox.fill(); if (main && Math.abs(q[0] - me[0]) + Math.abs(q[1] - me[1]) > 70 * big) text(h === 0 ? 'midnight' : h === 12 ? 'midday' : (h % 12) + (h < 12 ? ' am' : ' pm'), [q[0], q[1] - 15 * big], 13 * big + 1); });
      var body = function (kind, v, k) {
        var tone = kind === 'sun' ? '255,196,84' : '205,220,255', me = up(v), show1 = Math.max(0, Math.min(1, (v[2] + 0.03) / 0.04)), R = (kind === 'sun' ? 26 : 30) * big * k, g;
      if (show1 > 0) {
        if (k === 1 && skyOn) { g = ox.createLinearGradient(me[0], me[1], hq[0], hq[1]); g.addColorStop(0, 'rgba(' + tone + ',' + 0.55 * show1 + ')'); g.addColorStop(1, 'rgba(' + tone + ',.08)'); ox.strokeStyle = g; ox.lineWidth = 2; ox.beginPath(); ox.moveTo(me[0], me[1]); ox.lineTo(hq[0], hq[1]); ox.stroke(); } ox.globalAlpha = show1;
        if (kind === 'sun') {
          var low = Math.max(0, 1 - v[2] / 0.3), pu = 1 + 0.03 * sin(ts / 700); g = ox.createRadialGradient(me[0], me[1], R * 0.6, me[0], me[1], R * 5 * pu); g.addColorStop(0, 'rgba(255,' + Math.round(210 - 70 * low) + ',' + Math.round(110 - 70 * low) + ',.75)'); g.addColorStop(0.3, 'rgba(255,' + Math.round(170 - 60 * low) + ',60,.25)'); g.addColorStop(1, 'rgba(255,140,40,0)'); ox.fillStyle = g; ox.beginPath(); ox.arc(me[0], me[1], R * 5.1, 0, 7); ox.fill();
          g = ox.createRadialGradient(me[0], me[1], 0, me[0], me[1], R); g.addColorStop(0, '#fffbe6'); g.addColorStop(0.6, low > 0.6 ? '#ffd37a' : '#ffeaa0'); g.addColorStop(1, low > 0.6 ? '#ff8a2a' : '#ffbf3c'); ox.fillStyle = g; ox.beginPath(); ox.arc(me[0], me[1], R, 0, 7); ox.fill();
        } else {
          g = ox.createRadialGradient(me[0], me[1], R * 0.8, me[0], me[1], R * 3); g.addColorStop(0, 'rgba(190,210,255,' + 0.4 * lit + ')'); g.addColorStop(1, 'rgba(190,210,255,0)'); ox.fillStyle = g; ox.beginPath(); ox.arc(me[0], me[1], R * 3, 0, 7); ox.fill();
          var to = up(sl), way = Math.round(Math.atan2(to[1] - me[1], to[0] - me[0]) * 12) / 12, el = Math.round(half(m.l - s.l)), key = el + '/' + way; if (!face || face.key !== key) face = { key: key, c: moonFace(moonMap, el * RAD, way) }; ox.drawImage(face.c, me[0] - R, me[1] - R, 2 * R, 2 * R);
        }
        ox.globalAlpha = 1;
      }
      };
      if (kind === 'sun') body('moon', ml, 0.75); else body('sun', sl, 0.75);
      body(kind, v, 1);
      ox.fillStyle = '#ffd07a'; ox.beginPath(); ox.arc(hq[0], hq[1], 5 * big, 0, 7); ox.fill(); ox.strokeStyle = '#1a1206'; ox.lineWidth = 1.5; ox.stroke(); text('Home  ' + townTime([at.lat, at.lon, 0, ' home'], t), [hq[0] + 11, hq[1]], 15 * big + 1, 'left');
    }
    // Where the line of sunset or sunrise crosses the island, as near to home as it can be.
    function edge(s) {
      var best = null; var out = zoom < 0.9, step = out ? 0.25 : 0.05; for (var dl = out ? 3 : 1.3 / zoom; dl <= (out ? 14 : 3.4) && !best; dl += 0.3) [1, -1].forEach(function (g) {
        var lat = at.lat + g * dl; if (best || (!out && (lat > -34.6 || lat < -41.4))) return; var was = null;
        for (var lon = out ? 142 : 172.9; lon <= (out ? 210 : 178.5); lon += step) { var v = height(s, lat, lon) + 0.833; if (was !== null && (was > 0) !== (v > 0)) { best = spot(lat, lon - step * v / (v - was)); return; } was = v; }
      }); return best;
    }
    // When the sun or Moon next goes down (or comes up) in a town. The time stays for 40 minutes after, to see it go from town to town.
    var times = {};
    function townTime(c, t) {
      var k = kind + c[3], w = times[k]; if (w && t >= w.from && t < w.till) return w.text;
      var n = next(kind === 'sun' ? sunAt : moonAt, t - 2400000, c[0], c[1]), when = n.up ? n.set : n.rise; times[k] = { from: t, till: (when || t) + 2400000, text: when ? (n.up ? '↓ ' : '↑ ') + hm(when) : '' }; return times[k].text;
    }
    needLand();
    function size() { var k = Math.min(window.devicePixelRatio || 1, 1.5) * wide, w = Math.round(box.clientWidth * k), h = Math.round(box.clientHeight * k); if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; gl.viewport(0, 0, w, h); } }
    function pick(k) { kind = k; offset = 0; playing = false; free = 0; goal = null; words.t = 0; spin = 0; tip = 34; zoom = 1; pan = [0, 0]; mark(); }
    function mark() { [].forEach.call(box.querySelectorAll('[data-g]'), function (b) { var g = b.getAttribute('data-g'); b.className = g === kind || g === (near ? 'near' : 'far') || (g === 'live' && !playing && !offset) || (g === 'day' && playing) ? 'sel' : ''; if (g === 'day') b.textContent = playing ? '❚❚ Pause' : '▶ Play a day'; }); }
    box.querySelector('.globe-b').onclick = function (e) {
      var b = e.target.closest('[data-g]'), g = b && b.getAttribute('data-g'); if (!g) return;
      if (g === 'sun' || g === 'moon') pick(g); else if (g === 'near' || g === 'far') { near = g === 'near'; zoom = 1; pan = [0, 0]; if (!near) needGlobe(); mark(); } else if (g === 'live') pick(kind); else { playing = !playing; mark(); }
    };
    var level = false, glide = 0; // the zoom the + and − buttons are on their way to
    box.querySelector('.globe-z').onclick = function (e) { var b = e.target.closest('[data-z]'), z = b && +b.getAttribute('data-z'); if (b) glide = z ? Math.max(near ? 0.2 : 0.6, Math.min(near ? 9 : 3, (glide || zoom) * (z > 0 ? 1.7 : 1 / 1.7))) : 1; if (b) level = !z; };
    // One finger turns it, or moves the map when zoomed in; two fingers zoom.
    var touch = {}, two = null; // the fingers on it; two: where a pair was last
    function pair() { var k = Object.keys(touch); if (k.length < 2) return null; var a = touch[k[0]], b = touch[k[1]]; return { d: Math.max(20, Math.hypot(a.x - b.x, a.y - b.y)), x: (a.x + b.x) / 2 - box.clientWidth / 2, y: (a.y + b.y) / 2 - box.clientHeight / 2, a: Math.atan2(b.y - a.y, b.x - a.x) / RAD, ay: a.y, by: b.y }; }
    var held = null; // how the two fingers began, and what they turned out to do: 'tilt' (both up or down together) or 'zoom' (apart, together or round)
    cv.addEventListener('wheel', function (e) { e.preventDefault(); glide = 0; zoomTo(zoom * Math.exp(-e.deltaY * 0.0015), e.clientX - box.clientWidth / 2, e.clientY - box.clientHeight / 2); }, { passive: false });
    cv.onpointerdown = function (e) { glide = 0; level = false; touch[e.pointerId] = { x: e.clientX, y: e.clientY }; two = pair(); held = two && { s: two, does: '' }; pull = { x: e.clientX, y: e.clientY }; free = near ? free : 1; try { cv.setPointerCapture(e.pointerId); } catch (er) { /* fine without */ } };
    cv.onpointermove = function (e) {
      if (!pull) return; if (touch[e.pointerId]) touch[e.pointerId] = { x: e.clientX, y: e.clientY };
      if (two) {
        var n = pair(); if (!n) return;
        if (near && !held.does) {
          var b0 = held.s, ua = n.ay - b0.ay, ub = n.by - b0.by, wide = Math.abs(n.d - b0.d), round = Math.abs(half(n.a - b0.a)) * RAD * n.d / 2;
          if (ua * ub > 0 && Math.min(Math.abs(ua), Math.abs(ub)) > 9 && Math.abs(ua + ub) / 2 > 1.5 * Math.max(wide, round)) held.does = 'tilt'; else if (Math.max(wide, round) > 16 || Math.abs(n.x - b0.x) > 24) held.does = 'zoom'; else return;
          two = n; return;
        }
        if (near && held.does === 'tilt') tip = Math.max(14, Math.min(85, tip + (n.y - two.y) * 0.25));
        else { zoomTo(zoom * n.d / two.d, n.x, n.y); if (near) { spin = half(spin - half(n.a - two.a)); if (zoom > 1) shift(n.x - two.x, n.y - two.y); } }
        two = n; return;
      }
      if (near && zoom > 1.15) { shift(e.clientX - pull.x, e.clientY - pull.y); pull = { x: e.clientX, y: e.clientY }; return; }
      if (near) { spin = half(spin + (e.clientX - pull.x) * 0.2); tip = Math.max(14, Math.min(85, tip + (e.clientY - pull.y) * 0.2)); pull = { x: e.clientX, y: e.clientY }; return; } if (!cam) return; cam.lon -= (e.clientX - pull.x) * 0.25 / zoom; cam.lat = Math.max(-80, Math.min(80, cam.lat + (e.clientY - pull.y) * 0.25 / zoom)); pull = { x: e.clientX, y: e.clientY }; };
    cv.onpointerup = cv.onpointercancel = function (e) { delete touch[e.pointerId]; two = pair(); held = two && { s: two, does: '' }; var k = Object.keys(touch)[0]; pull = k ? { x: touch[k].x, y: touch[k].y } : null; };
    function say(t) {
      var which = kind === 'sun' ? sunAt : moonAt, k = Math.round(t / 60000), b = box.querySelector('.globe-t b'), s = box.querySelector('.globe-t span'), w = box.querySelector('.globe-w');
      if (words.k === k + kind) return; words.k = k + kind; b.textContent = playing || offset ? hm(t) : 'Live, ' + hm(t); s.textContent = new Date(t).toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long' });
      var a = which(t); if (!words.n || t < words.t || t > (words.till || 0) || words.kind !== kind) { words.n = next(which, t, at.lat, at.lon); words.t = t; words.kind = kind; words.till = Math.min(words.n.rise || t + 36e5, words.n.set || t + 36e5); }
      var n = words.n, up = height(a, at.lat, at.lon) > -0.9 && n.up, name = kind === 'sun' ? 'sun' : 'moon', lit = Math.round((1 - cos((moonAt(t).l - sunAt(t).l) * RAD)) * 50);
      var fall = kind === 'sun' ? ['Sunset', 'Sunrise'] : ['It sets', 'It comes up'];
      w.textContent = 'The ' + name + ' is ' + (up ? 'up' : 'down') + ' at home. ' + (up && n.set ? fall[0] + ' at ' + hm(n.set) + '.' : !up && n.rise ? fall[1] + ' at ' + hm(n.rise) + '.' : '') + (kind === 'moon' ? ' ' + lit + '% of it is lit.' : '');
    }
    function frame(ts) {
      if (!on) return; raf = requestAnimationFrame(frame);
      if (open && !open()) return close(); if (document.hidden) return;
      if (!playing && !pull && !glide && ts - drawn < (near ? 95 : 30)) return; // standing still, fewer pictures will do
      var dt = Math.min(0.1, (ts - (last || ts)) / 1000); last = ts;
      // A tablet that can't keep up draws it a little coarser.
      if (playing || pull) { words.slow = (words.slow || 0) * 0.95 + (ts - drawn > 40 ? 1 : 0); if (words.slow > 12 && wide > 0.5) { wide *= 0.8; words.slow = 0; } } drawn = ts;
      // (an hour a second; slower while it gets light or dark, which is what there is to see)
      if (playing) offset += dt * 3600000 * (near && Math.abs(height(sunAt(Date.now() + offset), at.lat, at.lon) + 1) < 6 ? 0.22 : 1); var t = Date.now() + offset, s = sunAt(t), m = moonAt(t), S = vec(s.lat, s.lon), Mv = vec(m.lat, m.lon), it = kind === 'sun' ? S : Mv;
      if (ts - wordsAt > 100) { wordsAt = ts; say(t); } size();
      var ready = near ? land.ready === 6 : globe.ready === 4; if (ready && !box.classList.contains('on')) box.classList.add('on'); over.style.display = near ? '' : 'none'; box.querySelector('.globe-c').style.display = near ? '' : 'none';
      if (level && glide) { var lv = Math.exp(-dt * 7); spin *= lv; pan = [pan[0] * lv, pan[1] * lv]; tip = 34 + (tip - 34) * lv; }
      if (glide) { zoomTo(zoom * Math.pow(glide / zoom, 1 - Math.exp(-dt * 7))); if (Math.abs(glide / zoom - 1) < 0.004) { zoomTo(glide); glide = 0; if (level) { spin = 0; tip = 34; pan = [0, 0]; level = false; } } }
      if (near) { pin.style.opacity = 0; if (ready) drawLand(ts, t, s, m, S, Mv); return; }
      gl.useProgram(globe.p); gl.disable(gl.DEPTH_TEST); gl.bindBuffer(gl.ARRAY_BUFFER, globe.tri); gl.disableVertexAttribArray(1); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
      if (!goal) goal = viewFrom(nz, it); if (!cam) cam = { lat: goal.lat, lon: goal.lon - 70 };
      if (!free) { var q = 1 - Math.exp(-dt * 2.2); cam.lon += half(goal.lon - cam.lon) * q; cam.lat += (goal.lat - cam.lat) * q; }
      var tall = box.clientHeight > box.clientWidth, dist = 7.4, z = vec(cam.lat, cam.lon), x = norm(cross([0, 1, 0], z)), y = cross(z, x), F = (tall ? 0.33 : 0.235) / zoom, E = z.map(function (v) { return v * dist; });
      // Shifted a little towards it, so that both the Earth and the sun or moon are in the picture.
      var far = kind === 'sun' ? 2.9 : 2.5, zf = 1 / zoom / zoom, sh = dot(it, x) * far * (tall ? 0.40 : 0.36) * zf, sv = dot(it, y) * far * 0.25 * zf; if (dot(it, z) < -0.2 && Math.abs(dot(it, x)) < 0.3) sh = 0;
      now.sh = now.sh == null ? sh : now.sh + (sh - now.sh) * Math.min(1, dt * 3); now.sv = now.sv == null ? sv : now.sv + (sv - now.sv) * Math.min(1, dt * 3);
      E = [0, 1, 2].map(function (i) { return E[i] + x[i] * now.sh + y[i] * now.sv; });
      var three = function (k, v) { gl.uniform3f(U[k], v[0], v[1], v[2]); };
      gl.uniform2f(U.R, cv.width, cv.height); three('E', E); three('X', x); three('Y', y); three('Z', z); three('S', S); three('M', Mv.map(function (v) { return v * 2.5; }));
      gl.uniform1f(U.T, (ts / 1000) % 1000); gl.uniform1f(U.F, F); gl.uniform1f(U.moonOn, kind === 'moon' ? 1 : 0); var fr = (dot(S, z) - (kind === 'moon' ? 0.3 : 0.78)) / 0.14; gl.uniform1f(U.sunOn, Math.max(0, Math.min(1, 1 - fr))); gl.uniform1f(U.drift, (t / 86400000 * 0.05) % 1); if (ready) gl.drawArrays(gl.TRIANGLES, 0, 3);
      // New Zealand's mark, while that side can be seen
      var r = [0, 1, 2].map(function (i) { return nz[i] - E[i]; }), dz = -dot(r, z), mn = Math.min(box.clientWidth, box.clientHeight) / 2, seen = dot(nz, norm(r)) < -0.08;
      pin.style.transform = 'translate(' + (box.clientWidth / 2 + dot(r, x) / dz / F * mn).toFixed(1) + 'px,' + (box.clientHeight / 2 - dot(r, y) / dz / F * mn).toFixed(1) + 'px)'; pin.style.opacity = seen && ready ? 1 : 0; pin.className = 'globe-nz' + (box.clientWidth / 2 + dot(r, x) / dz / F * mn > box.clientWidth - 130 ? ' left' : '');
    }
    mark(); raf = requestAnimationFrame(frame);
  }
  API.show = show; API.close = close; root.HubGlobe = API;
})(typeof window !== 'undefined' ? window : globalThis);
