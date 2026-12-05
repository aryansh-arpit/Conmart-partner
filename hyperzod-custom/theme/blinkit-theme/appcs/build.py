from PIL import Image, ImageDraw, ImageFont, ImageFilter, ImageChops
import numpy as np, os
S=2; W,H=1280*S,720*S
D='/workspace/blinkit/appcs/'; OUT='/workspace/blinkit/'
FP='/usr/share/fonts/truetype/sand-box/google/Poppins/Poppins-'
def F(w,sz): return ImageFont.truetype(FP+w+'.ttf', int(sz*S))
CHAR=(38,38,40); CORAL=(228,91,60); DCORAL=(184,66,43); TEAL=(15,107,104)
def s(v): return int(round(v*S))

# ---------- background ----------
yy,xx=np.mgrid[0:H,0:W].astype(np.float32)
c1=np.array([250,244,236],np.float32); c2=np.array([241,230,216],np.float32)
t=np.clip((xx/W)*0.7+(yy/H)*0.3,0,1)[...,None]
bg=c1*(1-t)+c2*t
# soft peach glow behind phone
cx,cy,r=s(930),s(360),s(330)
d=np.sqrt((xx-cx)**2+(yy-cy)**2)
g=np.clip(1-d/r,0,1)**1.6
bg=bg*(1-g[...,None]*0.55)+np.array([247,222,205],np.float32)*(g[...,None]*0.55)
rng=np.random.default_rng(3); bg+=rng.normal(0,2.2,(H,W,1))
base=Image.fromarray(np.clip(bg,0,255).astype(np.uint8)).convert('RGBA')

ov=Image.new('RGBA',(W,H),(0,0,0,0)); od=ImageDraw.Draw(ov)
# large circle disc behind composition
od.ellipse([s(700),s(95),s(1170),s(565)],fill=(244,226,211,255))
# thin coral arc
od.arc([s(655),s(60),s(1215),s(620)],start=200,end=345,fill=CORAL+(150,),width=s(2.2))
# dotted grid top-right
for i in range(9):
    for j in range(6):
        od.ellipse([s(1130+i*14)-s(1.6),s(40+j*14)-s(1.6),s(1130+i*14)+s(1.6),s(40+j*14)+s(1.6)],fill=CORAL+(70,))
# waves bottom-right (brand)
wv=Image.new('RGBA',(W,H),(0,0,0,0)); wd=ImageDraw.Draw(wv)
def wave(y0,amp,col,thick):
    pts=[]
    for x in range(s(560),W+s(20),s(8)):
        u=(x-s(560))/(W-s(560))
        pts.append((x, y0 - amp*np.sin(u*np.pi*0.95) - s(60)*u))
    poly=pts+[(W+s(20),H+s(10)),(s(560),H+s(10))]
    wd.polygon(poly,fill=col)
wave(s(760),s(95),CORAL+(235,),0)
wave(s(790),s(95),(46,46,50,245),0)
base.alpha_composite(ov); base.alpha_composite(wv)
# floor shadow ellipse
sh=Image.new('RGBA',(W,H),(0,0,0,0)); sd=ImageDraw.Draw(sh)
sd.ellipse([s(700),s(575),s(1250),s(625)],fill=(90,60,40,90))
sh=sh.filter(ImageFilter.GaussianBlur(s(14))); base.alpha_composite(sh)

def layer(path,scale,x,y,shadow=True):
    im=Image.open(D+path).convert('RGBA')
    im=im.resize((int(im.width*scale*S),int(im.height*scale*S)),Image.LANCZOS)
    if shadow:
        a=im.split()[3]
        shd=Image.new('RGBA',im.size,(60,40,25,0)); shd.putalpha(a.point(lambda v:int(v*0.35)))
        pad=Image.new('RGBA',(im.width+s(60),im.height+s(60)),(0,0,0,0)); pad.alpha_composite(shd,(s(30),s(30)))
        pad=pad.filter(ImageFilter.GaussianBlur(s(9)))
        base.alpha_composite(pad,(int(s(x))-s(30)+s(8),int(s(y))-s(30)+s(8)))
    base.alpha_composite(im,(int(s(x)),int(s(y))))

# ---------- phone ----------
def rr(d,box,r,**k): d.rounded_rectangle([s(b) for b in box],radius=s(r),**k)
def phone():
    PW,PH=236,478
    P=Image.new('RGBA',(s(PW+80),s(PH+80)),(0,0,0,0))
    # shadow
    sh=Image.new('RGBA',P.size,(0,0,0,0)); rr(ImageDraw.Draw(sh),(46,52,40+PW+6,40+PH+10),40,fill=(50,30,20,120))
    P.alpha_composite(sh.filter(ImageFilter.GaussianBlur(s(14))))
    d=ImageDraw.Draw(P); ox,oy=40,40
    rr(d,(ox,oy,ox+PW,oy+PH),40,fill=(58,58,62,255))
    rr(d,(ox+1.5,oy+1.5,ox+PW-1.5,oy+PH-1.5),38.5,fill=(24,24,27,255))
    # side buttons
    rr(d,(ox+PW-0.5,oy+120,ox+PW+2.5,oy+170),2,fill=(58,58,62,255))
    rr(d,(ox-2.5,oy+100,ox+0.5,oy+130),2,fill=(58,58,62,255))
    rr(d,(ox-2.5,oy+140,ox+0.5,oy+170),2,fill=(58,58,62,255))
    # screen
    sx0,sy0,sx1,sy1=ox+9,oy+9,ox+PW-9,oy+PH-9
    scr=Image.new('RGBA',(s(sx1-sx0),s(sy1-sy0)),(252,248,243,255)); q=ImageDraw.Draw(scr)
    w=sx1-sx0
    # header band
    q.rectangle([0,0,s(w),s(92)],fill=CORAL+(255,))
    q.text((s(18),s(14)),"9:41",font=F('SemiBold',8.5),fill=(255,255,255))
    # status icons
    for i,hh in enumerate([3,5,7,9]): q.rectangle([s(w-50+i*4),s(23-hh),s(w-48+i*4),s(23)],fill=(255,255,255))
    rr(q,(w-30,15,w-14,23),2,outline=(255,255,255),width=s(1))
    q.rectangle([s(w-28),s(17),s(w-19),s(21)],fill=(255,255,255))
    # app bar
    q.ellipse([s(14),s(36),s(34),s(56)],fill=(255,255,255))
    q.text((s(24),s(46)),"C",font=F('Bold',11),fill=CORAL,anchor='mm')
    q.text((s(40),s(46)),"Conmart",font=F('SemiBold',12),fill=(255,255,255),anchor='lm')
    rr(q,(w-66,38,w-14,54),8,fill=DCORAL+(255,))
    q.text((s(w-40),s(46)),"60 min",font=F('SemiBold',8),fill=(255,255,255),anchor='mm')
    # search
    rr(q,(14,64,w-14,84),10,fill=(255,255,255))
    q.ellipse([s(22),s(69),s(31),s(78)],outline=(150,150,150),width=s(1.3)); q.line([s(30),s(77),s(33),s(80)],fill=(150,150,150),width=s(1.3))
    q.text((s(38),s(74)),"Search cement, steel, tiles",font=F('Regular',7.2),fill=(150,150,150),anchor='lm')
    # categories
    cats=[(CORAL,"Cement"),(TEAL,"Steel"),((212,162,76),"Tiles"),((120,120,128),"Paint")]
    cw=(w-28)/4
    for i,(col,lab) in enumerate(cats):
        cx=14+cw*i+cw/2
        rr(q,(cx-17,100,cx+17,134),10,fill=col+(40,))
        # simple glyphs
        if i==0: rr(q,(cx-7,107,cx+7,127),2,fill=col)
        if i==1:
            for k in range(3): rr(q,(cx-10,108+k*7,cx+10,112+k*7),2,fill=col)
        if i==2:
            for a in range(2):
                for b in range(2): q.rectangle([s(cx-10+a*11),s(107+b*11),s(cx-1+a*11),s(116+b*11)],fill=col)
        if i==3: rr(q,(cx-8,108,cx+8,127),3,fill=col); q.rectangle([s(cx-8),s(111),s(cx+8),s(113)],fill=(255,255,255,120))
        q.text((s(cx),s(143)),lab,font=F('Medium',7.2),fill=(70,70,74),anchor='mm')
    # banner strip
    rr(q,(14,156,w-14,196),10,fill=TEAL+(255,))
    q.text((s(24),s(169)),"Delivery in 60 minutes",font=F('SemiBold',8.6),fill=(255,255,255),anchor='lm')
    q.text((s(24),s(183)),"Across Lucknow",font=F('Regular',7),fill=(255,255,255,210),anchor='lm')
    q.ellipse([s(w-50),s(162),s(w-22),s(190)],fill=(255,255,255,40))
    # product cards
    prods=[((196,168,128),"OPC Cement","₹415"),((90,90,96),"TMT Bar 12mm","₹780"),((224,220,212),"Wall Paint","₹1,250"),((208,160,120),"Floor Tiles","₹48")]
    cwid=(w-14*2-10)/2
    for i,(col,name,price) in enumerate(prods):
        a,b=i%2,i//2
        x0=14+a*(cwid+10); y0=206+b*118
        rr(q,(x0,y0,x0+cwid,y0+108),10,fill=(255,255,255),outline=(236,228,218),width=s(1))
        rr(q,(x0+8,y0+8,x0+cwid-8,y0+58),7,fill=(246,239,230))
        mx=x0+cwid/2
        if i==0: rr(q,(mx-12,y0+14,mx+12,y0+54),3,fill=col); rr(q,(mx-7,y0+26,mx+7,y0+40),1,fill=(176,146,106))
        if i==1:
            for k in range(4): rr(q,(mx-26,y0+20+k*8,mx+26,y0+25+k*8),2.5,fill=col)
        if i==2: rr(q,(mx-13,y0+18,mx+13,y0+52),3,fill=col); q.rectangle([s(mx-13),s(y0+24),s(mx+13),s(y0+27)],fill=(190,186,178)); q.rectangle([s(mx-13),s(y0+33),s(mx+13),s(y0+43)],fill=CORAL)
        if i==3:
            for aa in range(3):
                for bb in range(2): q.rectangle([s(mx-24+aa*16.5),s(y0+15+bb*18),s(mx-10+aa*16.5),s(y0+30+bb*18)],fill=col if (aa+bb)%2==0 else (226,196,166))
        q.text((s(x0+9),s(y0+70)),name,font=F('Medium',7.4),fill=(50,50,54),anchor='lm')
        q.text((s(x0+9),s(y0+89)),price,font=F('SemiBold',8.6),fill=(30,30,32),anchor='lm')
        rr(q,(x0+cwid-36,y0+81,x0+cwid-8,y0+97),6,fill=CORAL)
        q.text((s(x0+cwid-22),s(y0+89)),"ADD",font=F('SemiBold',6.8),fill=(255,255,255),anchor='mm')
    # bottom nav
    q.rectangle([0,s(sy1-sy0-34),s(w),s(sy1-sy0)],fill=(255,255,255))
    for i in range(4):
        cx=w/8+i*w/4
        q.ellipse([s(cx-5),s(sy1-sy0-26),s(cx+5),s(sy1-sy0-16)],fill=CORAL if i==0 else (200,196,190))
    rr(q,(w/2-35,sy1-sy0-7,w/2+35,sy1-sy0-4),1.5,fill=(40,40,40))
    # round mask
    m=Image.new('L',scr.size,0); rr(ImageDraw.Draw(m),(0,0,w,sy1-sy0),31,fill=255)
    P.paste(scr,(s(sx0),s(sy0)),m)
    # dynamic island
    rr(d,(ox+PW/2-30,oy+17,ox+PW/2+30,oy+35),9,fill=(10,10,12,255))
    # glare
    gl=Image.new('RGBA',P.size,(0,0,0,0)); gd=ImageDraw.Draw(gl)
    gd.polygon([(s(sx0),s(sy0)),(s(sx0+120),s(sy0)),(s(sx0),s(sy0+260))],fill=(255,255,255,18))
    P.alpha_composite(gl)
    return P

# layers: bag (back) -> phone -> bars -> cans
layer('L-bag.png',0.93,690,248)
P=phone(); base.alpha_composite(P,(s(800-40),s(118-40)))
layer('L-bars.png',0.86,826,454)
layer('L-cans.png',0.93,1022,410)

# ---------- text ----------
T=Image.new('RGBA',(W,H),(0,0,0,0)); d=ImageDraw.Draw(T)
logo=Image.open('/workspace/marketing/social_kit/brand/logo/conmart_wordmark_color.png').convert('RGBA')
lh=s(40); logo=logo.resize((int(logo.width*lh/logo.height),lh),Image.LANCZOS)
T.alpha_composite(logo,(s(64),s(98)))
X=s(64)
d.text((X,s(178)),"The Conmart App",font=F('SemiBold',58),fill=CHAR)
d.text((X,s(250)),"Coming soon",font=F('Bold',66),fill=DCORAL)
d.rounded_rectangle([X,s(350),X+s(64),s(354)],radius=s(2),fill=CORAL)
sub=F('Medium',25)
d.text((X,s(370)),"60-minute delivery of cement, steel,",font=sub,fill=(72,70,68))
d.text((X,s(404)),"tiles & more — right from your phone.",font=sub,fill=(72,70,68))
def badge(x,y,top,big):
    bw,bh=206,62
    shd=Image.new('RGBA',(W,H),(0,0,0,0)); rr(ImageDraw.Draw(shd),(x,y+4,x+bw,y+bh+4),bh/2,fill=(40,20,10,70))
    T.alpha_composite(shd.filter(ImageFilter.GaussianBlur(s(6))))
    rr(d,(x,y,x+bw,y+bh),bh/2,fill=(34,34,38))
    # generic phone glyph
    cx=x+34; cy=y+bh/2
    rr(d,(cx-9,cy-15,cx+9,cy+15),4,outline=(255,255,255),width=s(2.2))
    d.rounded_rectangle([s(cx-3),s(cy+9),s(cx+3),s(cy+11)],radius=s(1),fill=(255,255,255))
    d.text((s(x+58),s(y+20)),top,font=F('Medium',13),fill=(236,226,216),anchor='lm')
    d.text((s(x+58),s(y+41)),big,font=F('SemiBold',22),fill=(255,255,255),anchor='lm')
badge(64,466,"Coming soon on","Android")
badge(284,466,"Coming soon on","iPhone")
base.alpha_composite(T)

final=base.convert('RGB').resize((1280,720),Image.LANCZOS)
final.save(OUT+'app-coming-soon.png',optimize=True)
final.save(OUT+'app-coming-soon.jpg',quality=90,optimize=True,progressive=True)
def cover(im,bw,bh):
    sc=max(bw/im.width,bh/im.height); r=im.resize((round(im.width*sc),round(im.height*sc)),Image.LANCZOS)
    l=(r.width-bw)//2; t=(r.height-bh)//2; c=r.crop((l,t,l+bw,t+bh))
    m=Image.new('L',(bw,bh),0); ImageDraw.Draw(m).rounded_rectangle([0,0,bw-1,bh-1],radius=16,fill=255)
    o=Image.new('RGB',(bw,bh),(255,255,255)); o.paste(c,(0,0),m); return o
cover(final,681,310).save(OUT+'app-cs-desktop-crop.png')
cover(final,366,206).save(OUT+'app-cs-mobile-crop.png')
for f in ['app-coming-soon.png','app-coming-soon.jpg']: print(f,os.path.getsize(OUT+f)//1024,'KB')
