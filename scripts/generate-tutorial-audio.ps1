#Requires -Version 7.0
param(
    [ValidateSet('zh-TW', 'en')][string]$Language = 'zh-TW',
    [string]$Voice = 'marin',
    [string]$ApiKeyFile,
    [string]$OutputDirectory,
    [string[]]$Step
)

$ErrorActionPreference = 'Stop'
$model = 'gpt-realtime-2.1-mini'
$sampleRate = 24000
$apiKey = $env:OPENAI_API_KEY
if ($ApiKeyFile) {
    $keys = [regex]::Matches([IO.File]::ReadAllText($ApiKeyFile), '(?<![A-Za-z0-9_-])sk-[A-Za-z0-9_-]{30,}')
    if ($keys.Count -ne 1) { throw 'The key file must contain exactly one OpenAI API key.' }
    $apiKey = $keys[0].Value
}
if (!$apiKey) { throw 'Set OPENAI_API_KEY or pass -ApiKeyFile.' }

$repo = Split-Path -Parent $PSScriptRoot
if (!$OutputDirectory) { $OutputDirectory = Join-Path $repo 'dist/tutorial-audio' }
$outputPath = $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($OutputDirectory)
if ($Language -eq 'en') { $outputPath = Join-Path $outputPath 'en' }

Push-Location $repo
try {
    $metadata = node --input-type=module -e @"
import { tutorialSteps, tutorialIntroText, tutorialCompleteText, englishTutorialLines } from './dist/tutorial-steps.js';
const chinese = Object.fromEntries(Object.entries(tutorialSteps).map(([id, [, hint]]) => [id, hint]));
process.stdout.write(JSON.stringify('$Language' === 'en' ? englishTutorialLines : {
    ...chinese, intro: tutorialIntroText, complete: tutorialCompleteText,
}));
"@
    if ($LASTEXITCODE) { throw 'Could not read tutorial captions.' }
} finally {
    Pop-Location
}
$lines = $metadata | ConvertFrom-Json -AsHashtable
if ($Language -eq 'zh-TW') {
    $lines.undo = '點復原箭頭，把剛才填的顏色還原。'
    $lines.save = '點作品圖片按鈕，完成練習。'
    $lines.chest = '寶箱來囉！'
}
if (!$Step) { $Step = @($lines.Keys) }
$Step = @($Step | Select-Object -Unique)
foreach ($id in $Step) {
    if (!$lines.Contains($id)) { throw "Unknown tutorial step: $id" }
}

$accent = if ($Language -eq 'en') { 'Use natural, neutral American English.' }
else { 'Use naturally spoken Taiwanese Mandarin (Taiwan Guoyu). The expected transcription uses Traditional Chinese.' }
$instruction = "Read the user's message verbatim for a children's coloring lesson. $accent Use a warm, gently cheerful adult voice, clear consonants, and an unhurried pace with a small natural pause between sentences. Add no greeting, delivery notes, or extra words."

function Send-Event($socket, $event, $token) {
    $bytes = [Text.Encoding]::UTF8.GetBytes(($event | ConvertTo-Json -Depth 12 -Compress))
    [void]$socket.SendAsync([ArraySegment[byte]]::new($bytes), [Net.WebSockets.WebSocketMessageType]::Text, $true, $token).GetAwaiter().GetResult()
}

function Receive-Event($socket, $token) {
    $bytes = [byte[]]::new(16384)
    $message = [IO.MemoryStream]::new()
    try {
        do {
            $segment = $socket.ReceiveAsync([ArraySegment[byte]]::new($bytes), $token).GetAwaiter().GetResult()
            if ($segment.MessageType -eq [Net.WebSockets.WebSocketMessageType]::Close) {
                throw 'OpenAI closed the session before delivering the clip.'
            }
            $message.Write($bytes, 0, $segment.Count)
        } until ($segment.EndOfMessage)
        ConvertFrom-Json -InputObject ([Text.Encoding]::UTF8.GetString($message.ToArray()))
    } finally {
        $message.Dispose()
    }
}

function Get-TranscriptText([string]$phrase) {
    if ($Language -eq 'zh-TW') {
        # Transcription may use the simplified spelling of the same spoken words.
        $variants = '点點 叶葉 涂塗 满滿 后後 动動 画畫 宝寶 纸紙 选選 单單 开開 颜顏 红紅 绿綠 笔筆 帮幫 试試 刚剛 蓝藍 关關 饰飾 练練 习習 验驗 证證 还還 复復 换換 里裡 啰囉 请請 来來 图圖 现現 续續'
        foreach ($pair in ($variants -split ' ')) { $phrase = $phrase.Replace($pair[0], $pair[1]) }
    }
    ([regex]::Replace($phrase, '[\p{Z}\p{P}\s]', '')).ToLowerInvariant()
}

function Invoke-Narration([string]$text) {
    $socket = [Net.WebSockets.ClientWebSocket]::new()
    $timeout = [Threading.CancellationTokenSource]::new([TimeSpan]::FromSeconds(40))
    $audio = [IO.MemoryStream]::new()
    try {
        $socket.Options.SetRequestHeader('Authorization', "Bearer $apiKey")
        $endpoint = [Uri]"wss://api.openai.com/v1/realtime?model=$model"
        try {
            [void]$socket.ConnectAsync($endpoint, $timeout.Token).GetAwaiter().GetResult()
        } catch {
            $status = [regex]::Match($_.Exception.Message, '\b(?:401|403|404|429|5\d\d)\b').Value
            if ($status) { throw "OpenAI Realtime connection failed (HTTP $status)." }
            throw 'Could not connect to OpenAI Realtime.'
        }
        Send-Event $socket @{
            type = 'session.update'
            session = @{
                type = 'realtime'
                instructions = $instruction
                output_modalities = @('audio')
                audio = @{
                    input = @{turn_detection = $null}
                    output = @{format = @{type = 'audio/pcm'; rate = $sampleRate}; voice = $Voice}
                }
            }
        } $timeout.Token

        $transcript = ''
        while ($true) {
            $event = Receive-Event $socket $timeout.Token
            switch ($event.type) {
                'error' {
                    $code = $event.error.code ?? $event.error.type
                    if ($code -notmatch '^[A-Za-z0-9_]{1,60}$') { $code = 'unknown' }
                    throw "OpenAI Realtime error ($code)."
                }
                'session.updated' {
                    Send-Event $socket @{
                        type = 'conversation.item.create'
                        item = @{type = 'message'; role = 'user'; content = @(@{type = 'input_text'; text = $text})}
                    } $timeout.Token
                    Send-Event $socket @{type = 'response.create'} $timeout.Token
                }
                'response.output_audio.delta' {
                    $chunk = [Convert]::FromBase64String($event.delta)
                    $audio.Write($chunk, 0, $chunk.Length)
                }
                'response.output_audio_transcript.done' { $transcript = $event.transcript }
                'response.done' {
                    if ($event.response.status -ne 'completed') { throw 'OpenAI did not complete the audio response.' }
                    if (!$transcript) {
                        $transcript = ($event.response.output | ForEach-Object { $_.content | ForEach-Object { $_.transcript } }) -join ''
                    }
                    return @{Pcm = $audio.ToArray(); Transcript = $transcript}
                }
            }
        }
    } finally {
        $audio.Dispose()
        $timeout.Dispose()
        $socket.Dispose()
    }
}

function Write-Wav($path, [byte[]]$pcm) {
    $writer = [IO.BinaryWriter]::new([IO.File]::Create($path))
    try {
        $writer.Write([Text.Encoding]::ASCII.GetBytes('RIFF'))
        $writer.Write([int]($pcm.Length + 36))
        $writer.Write([Text.Encoding]::ASCII.GetBytes('WAVEfmt '))
        $writer.Write([int]16)
        $writer.Write([int16]1)
        $writer.Write([int16]1)
        $writer.Write([int]$sampleRate)
        $writer.Write([int]($sampleRate * 2))
        $writer.Write([int16]2)
        $writer.Write([int16]16)
        $writer.Write([Text.Encoding]::ASCII.GetBytes('data'))
        $writer.Write([int]$pcm.Length)
        $writer.Write($pcm)
    } finally {
        $writer.Dispose()
    }
}

$staging = Join-Path ([IO.Path]::GetTempPath()) ('garden-narration-' + [guid]::NewGuid())
[void][IO.Directory]::CreateDirectory($staging)
try {
    foreach ($id in $Step) {
        $text = $lines[$id]
        $expected = Get-TranscriptText $text
        try {
            $clip = Invoke-Narration $text
        } catch {
            if ($_.Exception.Message -notmatch 'Could not connect|timed out|operation was canceled|HTTP (429|5\d\d)') { throw }
            Start-Sleep -Seconds 1
            $clip = Invoke-Narration $text
        }
        if ((Get-TranscriptText $clip.Transcript) -cne $expected) { $clip = Invoke-Narration $text }
        if ((Get-TranscriptText $clip.Transcript) -cne $expected) {
            throw "Spoken text for $Language/$id differs from the script. Expected: $text Received: $($clip.Transcript)"
        }
        if ($clip.Pcm.Length -lt $sampleRate -or $clip.Pcm.Length % 2 -ne 0) {
            throw "Invalid PCM audio for $Language/$id."
        }
        Write-Wav (Join-Path $staging "$id.wav") $clip.Pcm
        $seconds = [math]::Round($clip.Pcm.Length / ($sampleRate * 2), 2)
        Write-Output "$Language/$id : ${seconds}s"
    }
    [void][IO.Directory]::CreateDirectory($outputPath)
    foreach ($id in $Step) {
        [IO.File]::Move((Join-Path $staging "$id.wav"), (Join-Path $outputPath "$id.wav"), $true)
    }
} finally {
    Get-ChildItem -LiteralPath $staging -File | Remove-Item
    [IO.Directory]::Delete($staging)
}
