# Reads or changes the state of the picker's own window, found by the pid the
# test started, through UI Automation's WindowPattern
#
#   powershell -NoProfile -File window-state.ps1 -ProcessId <pid> -Action <read|minimize|close|count>
param(
  [Parameter(Mandatory)][int]$ProcessId,
  [Parameter(Mandatory)][string]$Action
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes

$automation = [System.Windows.Automation.AutomationElement]
$condition = New-Object System.Windows.Automation.PropertyCondition(
  $automation::ProcessIdProperty, $ProcessId)
$windows = @($automation::RootElement.FindAll('Children', $condition) |
  Where-Object { $_.Current.ClassName -eq 'WinUIDesktopWin32WindowClass' })

if ($Action -eq 'count') { $windows.Count; return }
if ($windows.Count -eq 0) { throw 'no window' }

$pattern = $windows[0].GetCurrentPattern([System.Windows.Automation.WindowPattern]::Pattern)
switch ($Action) {
  'read' { $pattern.Current.WindowVisualState.ToString() }
  'minimize' { $pattern.SetWindowVisualState('Minimized') }
  'close' { $pattern.Close() }
  default { throw "unknown action '$Action'" }
}
