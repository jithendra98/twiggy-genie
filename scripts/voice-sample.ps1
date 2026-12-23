# Generate a test-only microphone input on Windows without recording or playing sound.
$ErrorActionPreference = "Stop"
Add-Type -AssemblyName System.Speech
$Folder = Join-Path (Split-Path -Parent $PSScriptRoot) ".local"
[System.IO.Directory]::CreateDirectory($Folder) | Out-Null
$Filename = Join-Path $Folder "meal-check.wav"
if (Test-Path -LiteralPath $Filename) {
    Write-Output "Using existing synthetic sample at $Filename"
    return
}
$Synth = [System.Speech.Synthesis.SpeechSynthesizer]::new()
try {
    $Synth.Rate = -2
    $Synth.SetOutputToWaveFile($Filename)
    $Synth.Speak("Please order a spicy vegetarian meal under three hundred rupees")
} finally {
    $Synth.Dispose()
}
Write-Output "Created $Filename"
