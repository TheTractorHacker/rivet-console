from PIL import Image, ImageDraw
N=1024; k=N/256
def rr(d,box,r,fill): d.rounded_rectangle([v*k for v in box], radius=r*k, fill=fill)
# diagonal gradient background
g=Image.new('RGBA',(N,N))
px=g.load()
c0=(0x25,0x63,0xEB); c1=(0x1E,0x3A,0x8A)
for y in range(N):
    for x in range(N):
        t=(x+y)/(2*(N-1))
        px[x,y]=tuple(int(c0[i]+(c1[i]-c0[i])*t) for i in range(3))+(255,)
mask=Image.new('L',(N,N),0); ImageDraw.Draw(mask).rounded_rectangle([0,0,N-1,N-1],radius=56*k,fill=255)
img=Image.new('RGBA',(N,N),(0,0,0,0)); img.paste(g,(0,0),mask)
d=ImageDraw.Draw(img)
rr(d,(30,44,226,184),16,(15,23,42,255))          # monitor bezel
rr(d,(41,55,215,173),8,(219,234,254,255))        # screen
rr(d,(108,184,148,200),0,(191,219,254,255))      # neck
rr(d,(76,198,180,212),7,(191,219,254,255))       # stand
# rivet (set rivet: dome, plates, shank) scaled into the screen
s=1.9; ox,oy=128-28*s, 114-30*s
def P(x,y): return (ox+x*s)*k,(oy+y*s)*k
navy=(30,58,138,255); mid=(147,197,253,255)
d.rectangle([*P(3,31),*P(53,38)],fill=mid)                        # plates
d.rectangle([*P(3,38),*P(53,45)],fill=(191,219,254,255))
d.pieslice([*P(7,14),*P(49,48)],180,360,fill=navy)                # dome
d.rectangle([*P(7,31),*P(49,32)],fill=navy)
d.rectangle([*P(22,31),*P(34,52)],fill=navy)                      # shank
d.pieslice([*P(18,44),*P(38,58)],0,180,fill=navy)                 # shop head
img.save('master-1024.png')
for z in (16,24,32,48,64,128,256,512):
    img.resize((z,z),Image.LANCZOS).save(f'icon-{z}.png')
img.resize((256,256),Image.LANCZOS).save('rivet-console.ico',sizes=[(16,16),(24,24),(32,32),(48,48),(64,64),(128,128),(256,256)])
# installer sidebar/header bitmaps (NSIS): header 150x57, sidebar 164x314 (BMP)
hd=Image.new('RGB',(150,57),(255,255,255)); hd.paste(img.resize((45,45),Image.LANCZOS),(100,6),img.resize((45,45),Image.LANCZOS)); hd.save('installerHeader.bmp')
sb=Image.new('RGB',(164,314),(0x1E,0x3A,0x8A)); ic=img.resize((120,120),Image.LANCZOS); sb.paste(ic,(22,60),ic); sb.save('installerSidebar.bmp')
