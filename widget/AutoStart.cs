using System.IO;
using System.Runtime.InteropServices;
using System.Security;
using System.Security.Principal;
using Microsoft.Win32;

namespace ReggioBus;

// Starts the widget from a scheduled task that fires at logon. The registry's Run key is worse for everyone: Explorer
// launches its entries one at a time and waited 30 seconds for this program before moving on to the next.
static class AutoStart
{
    const string RunKey = @"Software\Microsoft\Windows\CurrentVersion\Run", RunName = "ReggioBusWidget";
    static string TaskName => "ReggioBusWidget " + Environment.UserName; // All users share one task library.

    public static bool Enabled
    {
        get
        {
            try { return ReadTask() is { on: true } task && Same(task.exe) || RunEntry(); }
            catch (Exception e) when (Refused(e)) { return RunEntry(); }
        }
        set
        {
            try
            {
                if (value) WriteTask(); else DeleteTask();
                SetRunEntry(false);
            }
            // Some computers do not allow scheduled tasks. The Run key is slower but works.
            catch (Exception e) when (Refused(e)) { SetRunEntry(value); }
        }
    }

    // Replaces the Run entry of earlier versions. Runs in the background, after the card is up.
    public static void Migrate()
    {
        var thread = new Thread(() => { try { if (RunEntry()) Enabled = true; } catch (Exception e) when (Refused(e)) { } }) { IsBackground = true };
        thread.SetApartmentState(ApartmentState.STA);
        thread.Start();
    }

    static bool Refused(Exception e) => e is COMException or UnauthorizedAccessException or IOException or SecurityException;
    static bool Missing(Exception e) => e is FileNotFoundException || e.HResult == unchecked((int)0x80070002);
    static bool Same(string exe) => string.Equals(exe, Environment.ProcessPath, StringComparison.OrdinalIgnoreCase);

    static dynamic Root()
    {
        dynamic service = Activator.CreateInstance(Type.GetTypeFromProgID("Schedule.Service")!)!;
        service.Connect();
        return service.GetFolder("\\");
    }

    static (bool on, string exe)? ReadTask()
    {
        try
        {
            dynamic task = Root().GetTask(TaskName);
            return ((bool)task.Enabled, ((string)task.Definition.Actions[1].Path).Trim('"'));
        }
        catch (Exception e) when (Missing(e)) { return null; }
    }

    static void DeleteTask()
    {
        try { Root().DeleteTask(TaskName, 0); } catch (Exception e) when (Missing(e)) { }
    }

    // The defaults would run it at low priority, not at all on battery, and stop it after three days.
    static void WriteTask()
    {
        string user = WindowsIdentity.GetCurrent().User!.Value, exe = SecurityElement.Escape(Environment.ProcessPath!)!;
        Root().RegisterTask(TaskName, $"""
            <?xml version="1.0" encoding="UTF-16"?>
            <Task version="1.2" xmlns="http://schemas.microsoft.com/windows/2004/02/mit/task">
              <RegistrationInfo><Description>登录时启动雷焦公交小组件。可在小组件的右键菜单里关闭。</Description></RegistrationInfo>
              <Triggers><LogonTrigger><Enabled>true</Enabled><UserId>{user}</UserId></LogonTrigger></Triggers>
              <Principals><Principal id="Author"><UserId>{user}</UserId><LogonType>InteractiveToken</LogonType><RunLevel>LeastPrivilege</RunLevel></Principal></Principals>
              <Settings>
                <MultipleInstancesPolicy>IgnoreNew</MultipleInstancesPolicy>
                <DisallowStartIfOnBatteries>false</DisallowStartIfOnBatteries>
                <StopIfGoingOnBatteries>false</StopIfGoingOnBatteries>
                <AllowHardTerminate>false</AllowHardTerminate>
                <IdleSettings><StopOnIdleEnd>false</StopOnIdleEnd><RestartOnIdle>false</RestartOnIdle></IdleSettings>
                <ExecutionTimeLimit>PT0S</ExecutionTimeLimit>
                <Priority>4</Priority>
              </Settings>
              <Actions Context="Author"><Exec><Command>{exe}</Command></Exec></Actions>
            </Task>
            """, 6 /* create or update */, null, null, 3 /* as the logged-on user */);
    }

    static bool RunEntry()
    {
        using var key = Registry.CurrentUser.OpenSubKey(RunKey);
        return key?.GetValue(RunName) as string == "\"" + Environment.ProcessPath + "\"";
    }

    static void SetRunEntry(bool on)
    {
        using var key = Registry.CurrentUser.CreateSubKey(RunKey);
        if (on) key.SetValue(RunName, "\"" + Environment.ProcessPath + "\"");
        else key.DeleteValue(RunName, false);
    }
}
