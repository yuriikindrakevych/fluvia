#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <math.h>
#define W 2560
#define H 1100
#define N 9000
static float h1(int n){unsigned a=n*374761393u;a=(a^(a>>13))*1274126177u;a^=a>>16;return (a&0xffffff)/16777215.f;}
static float vn(float x,int s){int i=floorf(x);float f=x-i;f=f*f*(3-2*f);return h1(i+s*7919)*(1-f)+h1(i+1+s*7919)*f;}
typedef struct{float r,g,b;}C;
static C ramp(C*p,int n,float t){t=fmodf(t,1);if(t<0)t+=1;t*=n;int i=t;float f=t-i;f=f*f*(3-2*f);C a=p[i%n],b=p[(i+1)%n];return (C){a.r+(b.r-a.r)*f,a.g+(b.g-a.g)*f,a.b+(b.b-a.b)*f};}
int main(int c,char**v){int m=atoi(v[1]);
 C P[3][5]={{{1,.23,.20},{1,.52,.16},{1,.82,.45},{1,.36,.48},{.86,.10,.42}},{{.05,.45,1},{.10,.78,1},{.70,.95,1},{.20,.55,.98},{.04,.22,.85}},{{.62,.90,.10},{.10,.80,.42},{.80,1,.55},{.02,.62,.52},{.35,.85,.20}}};
 float A[3]={1.0,.62,.86};
 unsigned char*o=malloc(W*H*4);
#pragma omp parallel for schedule(dynamic,16)
 for(int x=0;x<W;x++){float*b=calloc(H*4,sizeof(float));float u=(float)x/W*6.2832f;float ph=m*2.1f;
  float a=1.15f*sinf(u*.8f+ph)+.75f*sinf(u*1.7f+1.3f*ph+1)+.55f*u*.6f;float q=u*.9f+ph*1.7f,cc=.5f+.10f*sinf(u*1.0f+ph)+.045f*sinf(u*2.2f+ph*2);
  float wd=A[m]*(.235f+.06f*sinf(u*.7f+ph+2));
  for(int k=0;k<N;k++){float s=2.f*k/N-1;float t=a+1.5f*s;float y=s*cosf(t)+.30f*sinf(2.6f*s+q)+.10f*sinf(6*s+u*1.5f+ph);
   float dy=cosf(t)-1.5f*s*sinf(t)+.78f*cosf(2.6f*s+q)+.6f*cosf(6*s+u*1.5f+ph);
   float z=s*sinf(t);float gl=expf(-dy*dy*9);
   float th=.62f+.38f*vn(s*260+z*2,m)*(.6f+.8f*vn(s*41,m+9));float ed=1-powf(fabsf(s),6);
   float py=(cc+wd*y)*H;int j=floorf(py);if(j<0||j>=H-1)continue;float f=py-j;
   C K=ramp(P[m],5,.42f*s+.10f*u+.18f*z);float L=.98f+.34f*z+.6f*gl;K.r=K.r*L+gl*.28f;K.g=K.g*L+gl*.28f;K.b=K.b*L+gl*.28f;
   float w=th*ed*(.75f+.5f*z)/N*H/(wd*H)*1.0f;
   for(int g=0;g<2;g++){float ww=w*(g?f:1-f);float*B=b+(j+g)*4;B[0]+=K.r*ww;B[1]+=K.g*ww;B[2]+=K.b*ww;B[3]+=ww;}}
  for(int y=0;y<H;y++){float*B=b+y*4;float w=B[3];float al=1-expf(-w*H/ (float)H*0.0f-w*470.f/1.0f*A[m]*.55f);unsigned char*q2=o+(y*W+x)*4;
   for(int i=0;i<3;i++){float z=w>0?B[i]/w:0;z=z<0?0:z>1?1:z;q2[i]=z*255;}q2[3]=al*255;}
  free(b);}
 fwrite(o,1,W*H*4,stdout);}
