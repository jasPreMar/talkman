import zlib, struct, sys
def load(path):
    b=open(path,"rb").read(); p=8; idat=b""
    while p<len(b):
        n,t=struct.unpack(">I4s",b[p:p+8]); d=b[p+8:p+8+n]; p+=12+n
        if t==b"IHDR": w,h,bd,ct=struct.unpack(">IIBB",d[:10])
        elif t==b"IDAT": idat+=d
    bpp={2:3,6:4,0:1,4:2}[ct]; raw=zlib.decompress(idat); s=w*bpp; rows=[]; prev=bytearray(s); q=0
    for y in range(h):
        f=raw[q]; cur=bytearray(raw[q+1:q+1+s]); q+=1+s
        if f==1:
            for i in range(bpp,s): cur[i]=(cur[i]+cur[i-bpp])&255
        elif f==2:
            for i in range(s): cur[i]=(cur[i]+prev[i])&255
        elif f==3:
            for i in range(s): cur[i]=(cur[i]+(((cur[i-bpp] if i>=bpp else 0)+prev[i])>>1))&255
        elif f==4:
            for i in range(s):
                a=cur[i-bpp] if i>=bpp else 0; b2=prev[i]; c=prev[i-bpp] if i>=bpp else 0
                pa=abs(b2-c); pb=abs(a-c); pc=abs(a+b2-2*c)
                cur[i]=(cur[i]+(a if pa<=pb and pa<=pc else b2 if pb<=pc else c))&255
        rows.append(cur); prev=cur
    return w,h,bpp,rows
for path in sys.argv[1:]:
    w,h,bpp,rows=load(path); bg=bytes(rows[2][2*bpp:2*bpp+3])
    x0,y0,x1,y1=w,h,-1,-1
    for y,r in enumerate(rows):
        for x in range(200,w,2):
            px=r[x*bpp:x*bpp+3]
            if abs(px[0]-bg[0])+abs(px[1]-bg[1])+abs(px[2]-bg[2])>4:
                if x<x0:x0=x
                if x>x1:x1=x
                if y<y0:y0=y
                y1=y
    print(path.split("/")[-2] if path.endswith("page.png") else path.split("/")[-1], (w,h), "bg",tuple(bg), "bbox",(x0,y0,x1,y1), "size",(x1-x0,y1-y0))
