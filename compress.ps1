Add-Type -AssemblyName System.Drawing

function Compress-JpegFile {
    param([string]$inputPath, [int]$quality)

    $originalSize = (Get-Item $inputPath).Length
    $img = [System.Drawing.Image]::FromFile($inputPath)

    $maxW = 800
    if ($img.Width -gt $maxW) {
        $ratio = $maxW / $img.Width
        $newH  = [int]($img.Height * $ratio)
        $bmp   = New-Object System.Drawing.Bitmap($maxW, $newH)
        $g     = [System.Drawing.Graphics]::FromImage($bmp)
        $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
        $g.DrawImage($img, 0, 0, $maxW, $newH)
        $g.Dispose()
        $img.Dispose()
        $img = $bmp
    }

    $codec  = [System.Drawing.Imaging.ImageCodecInfo]::GetImageEncoders() |
              Where-Object { $_.FormatDescription -eq 'JPEG' }
    $ep     = New-Object System.Drawing.Imaging.EncoderParameters(1)
    $ep.Param[0] = New-Object System.Drawing.Imaging.EncoderParameter(
        [System.Drawing.Imaging.Encoder]::Quality, [long]$quality)

    $ms = New-Object System.IO.MemoryStream
    $img.Save($ms, $codec, $ep)
    $img.Dispose()
    $bytes = $ms.ToArray()
    $ms.Dispose()

    [System.IO.File]::WriteAllBytes($inputPath, $bytes)

    $newSize = $bytes.Length
    $saved   = [int]((1 - $newSize / $originalSize) * 100)
    Write-Host ("  OK {0,-40} {1,5} KB -> {2,5} KB  (-{3}%)" -f `
        (Split-Path $inputPath -Leaf), [int]($originalSize/1024), [int]($newSize/1024), $saved)
}

$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$dirs  = @("Planet", "Satellite")

foreach ($dir in $dirs) {
    $fullDir = Join-Path $root $dir
    Write-Host "`nProcessing $dir ..."
    Get-ChildItem $fullDir -Filter "*.jpeg" | ForEach-Object {
        Compress-JpegFile -inputPath $_.FullName -quality 72
    }
}
Write-Host "`nAll done! Images compressed in-place."
