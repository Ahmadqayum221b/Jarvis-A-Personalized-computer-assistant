using System;
using System.IO;
using System.Net;
using System.Text;
using System.Diagnostics;
using System.Drawing;
using System.Threading;
using System.Runtime.InteropServices;
using System.Collections.Generic;
using System.Web.Script.Serialization;
using System.Windows.Forms;

namespace JarvisDesktop {
    static class Program {
        [STAThread] static void Main() {
            bool created;
            using (var mutex = new Mutex(true, "Local\\JarvisPersonalAssistantTray", out created)) {
                if (!created) { Open("http://127.0.0.1:4317/#assistant"); return; }
                string root = Path.GetFullPath(Path.Combine(AppDomain.CurrentDomain.BaseDirectory,"..",".."));
                try { Application.EnableVisualStyles(); Application.Run(new TrayContext(root)); }
                catch (Exception e) { File.AppendAllText(Path.Combine(root,"data","desktop-tray-error.log"), e.ToString()); MessageBox.Show(e.Message,"JARVIS startup"); }
                finally { mutex.ReleaseMutex(); }
            }
        }
        public static void Open(string target) { Process.Start(new ProcessStartInfo(target) { UseShellExecute=true }); }
    }
    sealed class Hotkey : NativeWindow, IDisposable {
        [DllImport("user32.dll")] static extern bool RegisterHotKey(IntPtr h,int id,uint modifiers,uint key);
        [DllImport("user32.dll")] static extern bool UnregisterHotKey(IntPtr h,int id);
        public event EventHandler Pressed;
        public bool Registered {get;private set;}
        public Hotkey() { CreateHandle(new CreateParams()); Registered=RegisterHotKey(Handle,1,0x4002,0x20); }
        protected override void WndProc(ref Message m) { if(m.Msg==0x0312&&Pressed!=null)Pressed(this,EventArgs.Empty);base.WndProc(ref m); }
        public void Dispose() {UnregisterHotKey(Handle,1);DestroyHandle();}
    }
    sealed class TrayContext : ApplicationContext {
        const string Base="http://127.0.0.1:4317";
        readonly JavaScriptSerializer json=new JavaScriptSerializer();
        readonly NotifyIcon tray;
        readonly Hotkey hotkey;
        readonly System.Windows.Forms.Timer timer;
        Process ownedNode;
        string token;
        readonly string statusFile;
        readonly string rootDirectory;
        int failedChecks;
        public TrayContext(string root) {
            rootDirectory=root;
            Directory.CreateDirectory(Path.Combine(root,"data"));
            statusFile=Path.Combine(root,"data","desktop","status.json");
            try { Bootstrap(); } catch {
                string nodeFile=Path.Combine(root,"data","desktop","node-path.txt");
                string node=File.Exists(nodeFile)?File.ReadAllText(nodeFile).Trim():"node";
                ownedNode=Start(node,"server.js",root);
            }
            try { Request("http://127.0.0.1:11434/api/tags",null); } catch {
                string ollama=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"Programs","Ollama","ollama.exe");
                if(File.Exists(ollama)) {
                    var info=new ProcessStartInfo(ollama,"serve"){UseShellExecute=false,CreateNoWindow=true,WorkingDirectory=root};
                    info.EnvironmentVariables["OLLAMA_HOST"]="127.0.0.1:11434";
                    info.EnvironmentVariables["OLLAMA_NO_CLOUD"]="1";
                    Process.Start(info);
                }
            }
            hotkey=new Hotkey();
            hotkey.Pressed+=delegate {Program.Open(Base+"/#assistant");};
            var menu=new ContextMenuStrip();
            menu.Items.Add("Open JARVIS",null,delegate {Program.Open(Base+"/#assistant");});
            menu.Items.Add("Tasks & reminders",null,delegate {Program.Open(Base+"/#today");});
            menu.Items.Add("Quit JARVIS",null,delegate {ExitThread();});
            tray=new NotifyIcon {Icon=SystemIcons.Information,Text=hotkey.Registered?"JARVIS - Ctrl+Space":"JARVIS - double-click to open (Ctrl+Space is busy)",Visible=true,ContextMenuStrip=menu};
            tray.DoubleClick+=delegate {Program.Open(Base+"/#assistant");};
            timer=new System.Windows.Forms.Timer {Interval=4000};
            timer.Tick+=CheckReminders;timer.Start();
            WriteStatus(true);
            for(int i=0;i<40;i++){try{Bootstrap();break;}catch{Thread.Sleep(250);}}
            Program.Open(Base+"/#assistant");
        }
        Process Start(string exe,string arguments,string root) {
            var p=new Process {StartInfo=new ProcessStartInfo(exe,arguments){UseShellExecute=false,CreateNoWindow=true,WorkingDirectory=root,RedirectStandardOutput=true,RedirectStandardError=true}};
            object logLock=new object();string log=Path.Combine(root,"data","desktop-server.log");
            DataReceivedEventHandler write=delegate(object sender,DataReceivedEventArgs e){if(e.Data!=null)lock(logLock)File.AppendAllText(log,e.Data+Environment.NewLine);};
            p.OutputDataReceived+=write;p.ErrorDataReceived+=write;p.Start();p.BeginOutputReadLine();p.BeginErrorReadLine();return p;
        }
        string Request(string url,string body) {
            var request=(HttpWebRequest)WebRequest.Create(url);request.Timeout=2000;request.ReadWriteTimeout=2000;request.Proxy=null;
            if(token!=null)request.Headers["X-Jarvis-Token"]=token;
            if(body!=null){request.Method="POST";request.ContentType="application/json";byte[] data=Encoding.UTF8.GetBytes(body);request.ContentLength=data.Length;using(var stream=request.GetRequestStream())stream.Write(data,0,data.Length);}
            using(var response=request.GetResponse())using(var stream=response.GetResponseStream())using(var reader=new StreamReader(stream))return reader.ReadToEnd();
        }
        void Bootstrap(){var b=(Dictionary<string,object>)json.DeserializeObject(Request(Base+"/api/bootstrap",null));token=(string)b["token"];}
        void CheckReminders(object sender,EventArgs e) {
            try {
                if(token==null)Bootstrap();
                var due=(object[])json.DeserializeObject(Request(Base+"/api/tasks/due","{}"));
                failedChecks=0;
                if(due.Length==0)return;
                var titles=new List<string>();foreach(Dictionary<string,object> item in due)titles.Add((string)item["title"]);
                string message=String.Join("; ",titles.ToArray());if(message.Length>500)message=message.Substring(0,497)+"...";
                tray.ShowBalloonTip(15000,due.Length>1?"JARVIS reminders":"JARVIS reminder",message,ToolTipIcon.Info);
                failedChecks=0;
            }catch{
                token=null;failedChecks++;
                if(failedChecks>=3&&(ownedNode==null||ownedNode.HasExited)){
                    try{string nodeFile=Path.Combine(rootDirectory,"data","desktop","node-path.txt");ownedNode=Start(File.Exists(nodeFile)?File.ReadAllText(nodeFile).Trim():"node","server.js",rootDirectory);failedChecks=0;}catch{}
                }
            }
        }
        void WriteStatus(bool running){File.WriteAllText(statusFile,json.Serialize(new {running=running,hotkey=hotkey.Registered,pid=Process.GetCurrentProcess().Id}));}
        protected override void ExitThreadCore(){timer.Stop();timer.Dispose();WriteStatus(false);hotkey.Dispose();tray.Visible=false;tray.Dispose();if(ownedNode!=null&&!ownedNode.HasExited)ownedNode.Kill();base.ExitThreadCore();}
    }
}
