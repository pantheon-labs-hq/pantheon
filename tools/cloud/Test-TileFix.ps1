# A person's corrections of the map tiles (helper/PantheonTileFix.cs), on a made-up level that the real reader cuts wrongly in
# both ways: a hall cut in two at its narrow middle, and two rooms taken for one. Joined, split, moved, undone and marked as
# reviewed; then more missions show the level again, turned, or half of it. Exit code 1 when a check fails.
# Runs in the cloud (tools/test-cloud.sh tiles) and from tools/Test-Pantheon.ps1.
param([string]$Helper = '')
$ErrorActionPreference = 'Stop'
$root = Split-Path (Split-Path $PSScriptRoot)
if (-not $Helper) { $Helper = Join-Path $root 'helper' }
$test = @'
using System.Linq;
namespace Pantheon {
public static class FixTest{static TrailWide.Sharp s;
 static void Dot(double x,double y,int v){int cx=(int)Math.Round(x),cy=(int)Math.Round(y);for(int j=-2;j<=2;j++)for(int i=-2;i<=2;i++){double d=Math.Sqrt((cx+i-x)*(cx+i-x)+(cy+j-y)*(cy+j-y));int k=(cy+j)*s.W+cx+i;int q=(int)(v*Math.Max(0,1.4-d/1.4));if(q>v)q=v;if(q>s.V[k])s.V[k]=(byte)q;}}
 static double turn,ox,oy;
 static void Line(int v,params double[] p){double a=turn*Math.PI/180,c=Math.Cos(a),n0=Math.Sin(a);var q=new double[p.Length];for(int i=0;i<p.Length;i+=2){double x=p[i]-450,y=p[i+1]-330;q[i]=c*x-n0*y+ox;q[i+1]=n0*x+c*y+oy;}p=q;for(int i=2;i<p.Length;i+=2){double dx=p[i]-p[i-2],dy=p[i+1]-p[i-1];int n=2*(int)Math.Max(Math.Abs(dx),Math.Abs(dy))+1;for(int k=0;k<=n;k++)Dot(p[i-2]+dx*k/n,p[i-1]+dy*k/n,v);}}
 static void Shape(params double[] p){Line(215,p.Concat(new[]{p[0],p[1]}).ToArray());}
 // which: which rooms this made-up mission showed
 static TrailWide.Plan Map(double t,bool hall2,bool second,int seed){turn=t;ox=600+seed;oy=600-seed;s=new TrailWide.Sharp{W=1200,H=1200,Looks=60};s.V=new byte[s.W*s.H];s.Seen=Enumerable.Repeat((byte)60,s.V.Length).ToArray();
  if(hall2)Shape(100,120, 270,120, 300,150, 300,190, 345,190, 345,150, 375,120, 520,120, 520,180, 552,180, 552,206, 520,206, 520,300, 375,300, 345,265, 345,216, 300,216, 300,265, 270,300, 200,300, 200,340, 174,340, 174,300, 100,300);
  else Shape(100,120, 270,120, 300,150, 300,190, 322,190, 322,216, 300,216, 300,265, 270,300, 200,300, 200,340, 174,340, 174,300, 100,300);
  Line(205,322,190,322,216); Line(205,140,160,180,160,180,240,140,240,140,160); if(hall2){Line(200,410,160,480,160,480,190); Line(200,410,260,470,260);}
  if(second){Shape(556,180, 590,180, 590,110, 760,110, 760,250, 800,250, 800,330, 590,330, 590,206, 556,206); Line(205,640,160,700,160,700,220,640,220,640,160); Line(200,620,280,740,280);}
  Shape(174,344, 200,344, 200,390, 330,390, 330,430, 330,500, 330,560, 90,560, 90,390, 174,390); Line(205,130,430,190,430,190,520,130,520,130,430);Line(200,240,460,290,460);
  Shape(333,393, 520,393, 560,440, 560,530, 520,557, 333,557); Line(205,420,460,480,460,480,510,420,510,420,460);
  var P=TrailWide.Cut(s);{double q=t*Math.PI/180,c=Math.Cos(q),n0=Math.Sin(q);var w=new List<float>();foreach(var z in new[]{new[]{150.0,250},new[]{230.0,220},new[]{320.0,203},new[]{400.0,220},new[]{480.0,240},new[]{540.0,193}}){double x=z[0]-450,y=z[1]-330;w.Add((float)((c*x-n0*y+ox)/2+s.X0));w.Add((float)((n0*x+c*y+oy)/2+s.Y0));}P.Way.Add(w.ToArray());}return P;}   // (a player who went through the hall)
 public static int N;static int bad;public static List<string> Out=new List<string>();static void Ck(string w,bool ok,object got=null){if(!ok)bad++;N++;if(!ok)Out.Add("FAIL "+w+" ("+got+")");}
 static string lib;static TileLib Lib(){var l=TileLib.From(File.ReadAllBytes(lib));l.Fixes=TileLib.FixesOf(lib);return l;}
 static TileLib Learn(TrailWide.Plan p,long at){var l=File.Exists(lib)?Lib():new TileLib{Fixes=TileLib.FixesOf(lib)};l.Place="Lua";l.At=at;l.Learn(p,"Orokin",new HashSet<TileSheet>());Directory.CreateDirectory(Path.GetDirectoryName(lib));File.WriteAllBytes(lib,l.Bytes());l.Fixes.Save();return l;}
 static string Sizes(TileLib l){return string.Join(" ",l.Tiles.Select(t=>t.W+"x"+t.H+"/d"+t.Doors.Count+"/m"+t.Missions).OrderBy(x=>x));}
 static bool Named(){var p=TileFixes.Open(Lib(),Path.Combine(Path.GetDirectoryName(Path.GetDirectoryName(lib)),"cuts"),"1001").P;var on=new HashSet<int>(p.Room);on.Remove(0);return p.Doors.Count>0&&p.Doors.All(d=>d.A!=d.B&&on.Contains(d.A)&&on.Contains(d.B));}
 static TileFixes.Answer Do(string what,string scene,int a,int b,double[] p=null,string tile=null,bool on=true){var o=TileFixes.Change(lib,what,scene,a,b,p,tile,on);return o;}
 // The review queue, suggestions, the same tile from other missions, and the score, on a library of its own.
 static string Num(string json,string key){var m=System.Text.RegularExpressions.Regex.Match(json,"\""+key+"\":(\\d+)");return m.Success?m.Groups[1].Value:"";}
 static void Quick(string dir)
 {
   var was=lib;lib=Path.Combine(dir,"tiles","library","tiles.bin");string cuts=Path.Combine(dir,"tiles","cuts");Learn(Map(0,true,true,0),1001);var l=Learn(Map(90,true,true,3),1002);
   var s=TileFixes.Open(l,cuts,"1001");var p=s.P;Func<double,double,int> at=(x,y)=>p.Room[Cell(p,x,y)];int A=at(220,140),B=at(450,140),W=at(230,400),C=at(700,300);
   Ck("the path is kept with the map",p.Way.Count==1&&p.Way[0].Length==12);
   string q=TileFixes.PageList(lib);Ck("the queue asks about every tile and each place taken for one",Num(q,"waiting")=="6",Num(q,"waiting"));
   int first=q.IndexOf("\"queue\":[")+9;var head=q.Substring(first,q.IndexOf('}',first)-first);Ck("a tile the player walked through or a slim border comes first",head.Contains("\"kind\":\"tile\"")||head.Contains("walked"),head);
   string far=s.Refs[C];Ck("review",Do("review","1001",0,0,null,far).Problem=="");q=TileFixes.PageList(lib);Ck("a reviewed tile leaves the queue, and its border counts as right in both missions",Num(q,"waiting")=="5"&&Num(q,"right")=="2"&&Num(q,"wrong")=="0",q.Substring(q.IndexOf("\"score\"")));
   Ck("one tile confirmed",Do("pass","1001",0,0).Problem==""&&TileFixes.Open(Lib(),cuts,"1001").P.Joined[0].Hand);q=TileFixes.PageList(lib);Ck("it is not asked again, and counts",Num(q,"waiting")=="4"&&Num(q,"right")=="3",q.Substring(q.IndexOf("\"score\"")));
   Ck("asked twice: answered",Do("pass","1001",0,0).Problem!="");Do("undo",null,0,0);q=TileFixes.PageList(lib);Ck("undone, it is asked again and counts no more",Num(q,"waiting")=="5"&&Num(q,"right")=="2");
   byte[] tiles=File.ReadAllBytes(lib);var time=File.GetLastWriteTimeUtc(lib);System.Threading.Thread.Sleep(30);Do("review",null,0,0,null,s.Refs[W]);Ck("a review alone does not write the library again",File.GetLastWriteTimeUtc(lib)==time);Do("undo",null,0,0);
   // The hall made one, the reader's border there is the first suggestion for a line through it, and within a cell or two of it.
   Do("join","1001",A,B);q=TileFixes.PageList(lib);Ck("a border taken away counts as wrong",Num(q,"wrong")=="1",q.Substring(q.IndexOf("\"score\"")));
   s=TileFixes.Open(Lib(),cuts,"1001");p=s.P;var g=TileFixes.Suggest(p,at(220,140),0);double sx=0,sy=0;if(g.Count>0){sx=(g[0][0]+g[0][2])/2;sy=(g[0][1]+g[0][3])/2;}int want=Cell(p,322,203);Ck("the narrow middle of the hall is suggested first",g.Count>=1&&Math.Abs(sx-want%p.W)<3&&Math.Abs(sy-want/p.W)<3&&g[0][4]>0.9,g.Count+" "+sx+","+sy+" for "+want%p.W+","+want/p.W);
   Ck("a plain room gets none",TileFixes.Suggest(p,at(700,300),0).Count==0);
   Ck("taken, it splits the hall there",Do("split","1001",at(220,140),0,g[0].Take(4).ToArray()).Problem=="");Do("undo",null,0,0);Do("undo",null,0,0);
   // The other mission still has the hall in two, so it cut the joined one differently.
   Do("join","1001",A,B);s=TileFixes.Open(Lib(),cuts,"1001");p=s.P;string hall=s.Refs[at(220,140)];
   string m=TileFixes.Same(lib,hall,false);Ck("the hall is found in both missions, and the one that cut it otherwise is told",m.Split(new[]{"\"cut\":\"same\""},StringSplitOptions.None).Length==2&&m.Split(new[]{"\"cut\":\"other\""},StringSplitOptions.None).Length==2,m);Ck("a tile that is none",TileFixes.Same(lib,"none",false)=="");
   lib=was;
 }
 static int Cell(TrailWide.Plan p,double x,double y){return (int)((y-330+600)-p.Y0*2)*p.W+(int)((x-450+600)-p.X0*2);}
 public static void Run(string dir,bool pictures){lib=Path.Combine(dir,"tiles","library","tiles.bin");TileFixes.KeepCuts=true;TileFixes.Use();
  var l=Learn(Map(0,true,true,0),1001);Ck("4 tiles, two of them wrong",l.Tiles.Count==4,Sizes(l));
   
   var sc=TileFixes.Open(Lib(),Path.Combine(dir,"tiles","cuts"),"1001");var p=sc.P;Func<double,double,int> at=(x,y)=>p.Room[(int)((y-330+600)-(p.Y0-0)*2)*p.W+(int)((x-450+600)-p.X0*2)];int A=at(220,140),B=at(450,140),W=at(230,400);Ck("the two rooms taken for one are told",p.Joined.Count==1&&p.Joined[0].Open==1,p.Joined.Count);
   Func<double[],double[]> cell=q=>{var o=new double[q.Length];for(int i=0;i<q.Length;i+=2){o[i]=q[i]-450+600-p.X0*2;o[i+1]=q[i+1]-330+600-p.Y0*2;}return o;};
   Ck("a line that divides nothing is refused",Do("split","1001",W,0,cell(new double[]{220,440,225,450})).Problem!="");
   Ck("join",Do("join","1001",A,B).Problem=="");var l2=Lib();Ck("after joining, each border still names two tiles of the map",Named());Ck("one hall now, with its 2 doors",l2.Tiles.Count==3&&l2.Tiles.Any(t=>t.Doors.Count==2&&t.W>400),Sizes(l2));
   var jb=l2.Tiles.Single(t=>t.W>400&&t.Doors.Count==2).Ref;
   Ck("split",Do("split","1001",W,0,cell(new double[]{331,400,331,550})).Problem=="");l2=Lib();Ck("two rooms now",l2.Tiles.Count==4,Sizes(l2));Ck("each border left on the map still names the tiles on both its sides",Named());
   Ck("undo",Do("undo",null,0,0).Problem=="");Ck("undone",Lib().Tiles.Count==3,Sizes(Lib()));Ck("redo",Do("redo",null,0,0).Problem==""&&Lib().Tiles.Count==4,Sizes(Lib()));
   string want=string.Join(" ",Lib().Tiles.Select(t=>t.Ref).OrderBy(x=>x));
   foreach(double t in new[]{0.0,90,180,37}){l=Learn(Map(t,true,true,3),2000+(long)t);Ck("the same tiles after a mission turned "+t,string.Join(" ",l.Tiles.Select(x=>x.Ref).OrderBy(x=>x))==want,Sizes(l)+" applied "+((TileFixes)l.Fixes).Applied);}
   l=Learn(Map(0,false,false,5),3000);Ck("the same guess is found on another map",TileFixes.PageAlike(lib,"3000",0).Length>0);Ck("half the hall alone teaches nothing",l.Tiles.Count==4,Sizes(l));
   Ck("review",Do("review",null,0,0,null,jb).Problem=="");var hall=Lib().Tiles.Single(t=>t.Ref==jb);var d0=hall.Doors[0];
   Ck("door off",Do("door",null,0,0,new[]{2*d0.X+hall.W/2.0,2*d0.Y+hall.H/2.0},jb,false).Problem=="");l=Learn(Map(90,true,true,2),4000);Ck("a door taken off stays off",l.Tiles.Single(t=>t.Ref==jb).Doors.Count==1,Sizes(l));Ck("nothing to ask",TileFixes.PageList(lib).Contains("\"odd\":[]"));
   Ck("undo the door",Do("undo",null,0,0).Problem==""&&Lib().Tiles.Single(t=>t.Ref==jb).Doors.Count==2);
   var share=File.ReadAllText(Path.Combine(dir,"tiles","share-ready.json"));Ck("shared: reviewed and retired",share.Contains("\"reviewed\":1")&&share.Contains("\"retired\":[{\"set\":\"Lua_Orokin\""),share.Length+" "+System.Text.RegularExpressions.Regex.Matches(share,"\"set\":").Count+" retired");
   // a library lost: the reviewed tile comes back
   var keep=File.ReadAllBytes(lib);File.Delete(lib);Do("review",null,0,0,null,jb,false);Ck("a reviewed tile outlives a lost library",Lib().Tiles.Count==1);Do("undo",null,0,0);File.WriteAllBytes(lib,keep);
   // beside the helper's loop: a number at once, the answer by it, one after another. The lock the work needs is held here meanwhile,
   // so the change's number can only come first; a limit in milliseconds failed on a busy PC (2026-12-27)
   {var one=typeof(TileFixes).GetField("one",System.Reflection.BindingFlags.NonPublic|System.Reflection.BindingFlags.Static).GetValue(null);int n1,n2;string early;lock(one){n1=TileFixes.BeginChange(lib,"undo",null,0,0,null,null,true);early=TileFixes.Later(n1,20)[0];}System.Threading.Thread.Sleep(20);n2=TileFixes.BeginList(lib);var a1=TileFixes.Later(n1,30000);var a2=TileFixes.Later(n2,30000);string now=TileFixes.PageList(lib);
   Ck("a change goes on beside the helper's loop, and the list after it knows of it",early=="later"&&a1[0]=="done"&&a1[1].StartsWith("{\"problem\":\"\"")&&a2[0]=="done"&&a2[1]==now,early+" "+a1[0]+" "+a1[1]+"; list "+a2[0]+", as it is now "+(a2[1]==now));Ck("a number that is none",TileFixes.Later(n2+5,0)[0]=="gone");Do("redo",null,0,0);
   // in the order they were asked for, whichever thread gets its turn first
   {var go=typeof(TileFixes).GetMethod("Begin",System.Reflection.BindingFlags.NonPublic|System.Reflection.BindingFlags.Static);var came=new List<int>();int last=0;for(int i=0;i<60;i++){int k=i;Func<string> ask=delegate{lock(came)came.Add(k);System.Threading.Thread.Sleep(k%3);return "";};last=(int)go.Invoke(null,new object[]{ask});}bool all=TileFixes.Later(last,30000)[0]=="done";Ck("sixty asked for at once are done in their order",all&&came.SequenceEqual(Enumerable.Range(0,60)),string.Join(" ",came));}
   for(int i=0;i<12;i++)TileFixes.Later(TileFixes.BeginSame(lib,"none"),30000);TileFixes.BeginSame(lib,"none");Ck("old answers go",TileFixes.Later(n1,0)[0]=="gone");}
   // two library tiles by their doors
   var other=Lib().Tiles.First(t=>t.Ref!=jb&&t.Doors.Count>0);string sid="tile:"+jb+":0:"+other.Ref+":0";string cuts=Path.Combine(dir,"tiles","cuts");var ts=TileFixes.Open(Lib(),cuts,sid);Ck("two tiles side by side",ts!=null&&ts.P.Rooms==2);Ck("one tile",TileFixes.Open(Lib(),cuts,"tile:"+jb)!=null);Ck("an id that is none",TileFixes.Open(Lib(),cuts,"..\\x")==null);if(pictures)Ck("the page's text",TileFixes.PageScene(lib,sid).Length>1000&&TileFixes.PageScene(lib,"..\\x")=="");
   var s2=TileFixes.Open(Lib(),Path.Combine(dir,"tiles","cuts"),"1001");p=s2.P;int L=at(230,400),R=at(450,420);Ck("L and R differ",L!=R&&L>0&&R>0,L+" "+R);var mv=Do("move","1001",L,R,cell(new double[]{300,385,300,565}));Ck("moved",mv.Problem=="",Sizes(Lib()));
   l=Learn(Map(90,true,true,1),5000);string had2=Sizes(l);Ck("a border corrected twice stays as last set",l.Tiles.Count==4,had2);
   
   var h2=Lib().Tiles.Single(t=>t.Ref==jb);var gone=h2.Doors[0];Do("review",null,0,0,null,jb,false);var lx=Lib();lx.Tiles.Single(t=>t.Ref==jb).Doors.RemoveAt(0);File.WriteAllBytes(lib,lx.Bytes());Do("review",null,0,0,null,jb,true);l=Learn(Map(0,true,true,4),6000);Ck("a door it lacks is asked, not added",l.Tiles.Single(t=>t.Ref==jb).Doors.Count==1&&TileFixes.PageList(lib).Contains("\"odd\":[{\"a\":0,\"ref\":\""+jb),TileFixes.PageList(lib));
   Ck("taken over",Do("odd",null,0,0).Problem==""&&Lib().Tiles.Single(t=>t.Ref==jb).Doors.Count==2&&TileFixes.PageList(lib).Contains("\"odd\":[]"));
   
  
   // a border the reader was not sure of, confirmed: rooms whose way on is closed by a line but open to nothing beside it
   var cutId="6000";var sc3=TileFixes.Open(Lib(),Path.Combine(dir,"tiles","cuts"),cutId);var sure=sc3.P.Doors[0];Ck("a sure border needs no word",Do("keep",cutId,sure.A,sure.B).Problem!="");Ck("a door in the open is refused",Do("door",null,0,0,new double[]{-90,-90,-60,-90},jb).Problem!="");
   var bin=Path.Combine(dir,"tiles","library","corrections.bin");File.WriteAllBytes(bin,new byte[]{1,2,3});Ck("damaged corrections: nothing is changed",Do("undo",null,0,0).Problem!=""&&File.ReadAllBytes(bin).Length==3);var tw=new TrailWide{LibPath=lib};tw.OpenLib();Ck("and nothing is learned over them",tw.Lib==null&&tw.LibError!="",tw.LibError);

   Quick(Path.Combine(dir,"quick")); }
}
}
'@
# One file: every file's own 'using' lines first, then their code.
$all = @('PantheonTrailWide.cs', 'PantheonTileLib.cs', 'PantheonTileFix.cs', 'PantheonTileReview.cs' | ForEach-Object { [System.IO.File]::ReadAllText((Join-Path $Helper $_)) }) + $test
$use = [regex]'(?m)^using [A-Za-z.]+;\r?$'
$src = ((@($all | ForEach-Object { $use.Matches($_) | ForEach-Object { $_.Value.Trim() } }) | Select-Object -Unique) -join "`n") + "`n" + (@($all | ForEach-Object { $use.Replace($_, '') }) -join "`n")
$refs = $(if ($PSVersionTable.PSVersion.Major -ge 6) { @(Get-ChildItem -LiteralPath (Join-Path $PSHOME 'ref') -Filter '*.dll' | ForEach-Object { $_.FullName }) + @('System.Drawing.Common.dll', 'System.Private.Windows.Core.dll' | ForEach-Object { Join-Path $PSHOME $_ } | Where-Object { Test-Path -LiteralPath $_ }) } else { 'System.Drawing', 'System.Core' })
Add-Type -TypeDefinition $src -Language CSharp -ReferencedAssemblies $refs -IgnoreWarnings -WarningAction SilentlyContinue
$scratch = Join-Path ([IO.Path]::GetTempPath()) ('tile-fix-' + [guid]::NewGuid().ToString('N')); [void](New-Item -ItemType Directory $scratch)
# (pictures need Windows' own drawing)
try { [Pantheon.FixTest]::Run($scratch, ([IO.Path]::DirectorySeparatorChar -eq '\')) } finally { Remove-Item -LiteralPath $scratch -Recurse -Force }
$bad = @([Pantheon.FixTest]::Out); $bad
"$([Pantheon.FixTest]::N - $bad.Count) of $([Pantheon.FixTest]::N) tile correction checks passed"
exit [int][bool]$bad.Count
