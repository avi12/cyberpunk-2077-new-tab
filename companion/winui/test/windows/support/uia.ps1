# Does one thing to a control of a picker's window, the way a user or an
# assistive tool does, through UI Automation: the window is found by the pid
# we started (never by its title), the control by its AutomationId. The result
# is one line of JSON on stdout, or nothing.
#
#   powershell -NoProfile -File uia.ps1 -ProcessId <pid> `
#     -Action <exists|names|invoke|select> [-Id <automation id>]
#
# No action sends keys or moves the mouse: every one is a UI Automation pattern
# call, so the desktop of whoever runs it stays untouched.
param(
  [Parameter(Mandatory)][int]$ProcessId,
  [Parameter(Mandatory)][string]$Action,
  [string]$Id = ''
)

[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes

$automation = [System.Windows.Automation.AutomationElement]
$pauseMilliseconds = 150

function Find-Window {
  $condition = New-Object System.Windows.Automation.PropertyCondition(
    $automation::ProcessIdProperty, $ProcessId)
  # A TextBox makes Windows add a text input indicator window to the process,
  # which can be listed first: the picker's own window is the WinUI one.
  $windows = $automation::RootElement.FindAll('Children', $condition)
  $window = $windows | Where-Object {
    $_.Current.ClassName -eq 'WinUIDesktopWin32WindowClass' } |
    Select-Object -First 1
  if ($null -eq $window) { throw 'the picker has no window' }
  $window
}

function Invoke-Action {
  $window = Find-Window
  if ($Action -eq 'names') {
    $all = $window.FindAll('Descendants',
      [System.Windows.Automation.Condition]::TrueCondition)
    return @($all | ForEach-Object { $_.Current.Name } | Where-Object { $_ -ne '' })
  }
  $condition = New-Object System.Windows.Automation.PropertyCondition(
    $automation::AutomationIdProperty, $Id)
  $element = $window.FindFirst('Descendants', $condition)
  if ($Action -eq 'exists') { return $null -ne $element }
  if ($null -eq $element) { throw "no control '$Id'" }
  switch ($Action) {
    'invoke' {
      $element.GetCurrentPattern(
        [System.Windows.Automation.InvokePattern]::Pattern).Invoke()
    }
    'select' {
      $element.GetCurrentPattern(
        [System.Windows.Automation.SelectionItemPattern]::Pattern).Select()
    }
    default { throw "unknown action '$Action'" }
  }
  Start-Sleep -Milliseconds $pauseMilliseconds
}

Invoke-Action | ConvertTo-Json -Compress
