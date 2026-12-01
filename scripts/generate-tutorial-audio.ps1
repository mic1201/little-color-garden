#Requires -Version 7.0
param([ValidateSet('zh-TW', 'en')][string]$Language = 'zh-TW')

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Speech
Push-Location (Split-Path -Parent $PSScriptRoot)
try {
    $metadata = node --input-type=module -e @"
import { tutorialSteps, tutorialIntroText, tutorialCompleteText, englishTutorialLines } from './dist/tutorial-steps.js';
const chinese = Object.fromEntries(Object.entries(tutorialSteps).map(([id, [, hint]]) => [id, hint]));
process.stdout.write(JSON.stringify('$Language' === 'en' ? englishTutorialLines : {
    ...chinese, intro: tutorialIntroText, complete: tutorialCompleteText,
}));
"@
    if ($LASTEXITCODE) { throw 'Could not read tutorial captions.' }
    $lines = $metadata | ConvertFrom-Json -AsHashtable
    if ($Language -eq 'zh-TW') {
        $lines.undo = '點復原箭頭，把剛才填的顏色還原。'
        $lines.save = '點作品圖片按鈕，完成練習。'
        $lines.chest = '寶箱來囉！'
    }

    $folder = if ($Language -eq 'en') { 'dist/tutorial-audio/en' } else { 'dist/tutorial-audio' }
    $output = New-Item -ItemType Directory -Path $folder -Force
    $voice = [System.Speech.Synthesis.SpeechSynthesizer]::new()
    try {
        $voiceName = if ($Language -eq 'en') { 'Microsoft Zira Desktop' } else { 'Microsoft Hanhan Desktop' }
        $voice.SelectVoice($voiceName)
        # Raise pitch and formants together, with slower synthesis to keep the instructions clear.
        $voice.Rate = -1
        $sourceRate = 22050
        $playbackRate = 26460
        $format = [System.Speech.AudioFormat.SpeechAudioFormatInfo]::new(
            $sourceRate, [System.Speech.AudioFormat.AudioBitsPerSample]::Sixteen,
            [System.Speech.AudioFormat.AudioChannel]::Mono
        )
        foreach ($id in $lines.Keys) {
            $path = Join-Path $output.FullName "$id.wav"
            $voice.SetOutputToWaveFile($path, $format)
            $voice.Speak($lines[$id])
            $voice.SetOutputToNull()

            # The SAPI PCM file starts with a RIFF header and a fixed format chunk.
            $wave = [IO.File]::ReadAllBytes($path)
            if ([Text.Encoding]::ASCII.GetString($wave, 8, 8) -cne 'WAVEfmt ' -or
                [BitConverter]::ToInt32($wave, 24) -ne $sourceRate) {
                throw "Unexpected WAV header for $id."
            }
            [BitConverter]::GetBytes([int]$playbackRate).CopyTo($wave, 24)
            [BitConverter]::GetBytes([int]($playbackRate * 2)).CopyTo($wave, 28)
            [IO.File]::WriteAllBytes($path, $wave)
        }
    } finally {
        $voice.Dispose()
    }
} finally {
    Pop-Location
}
