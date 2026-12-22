param(
  [string]$Font=(Join-Path $PSScriptRoot '../assets/fonts/Poppins-Bold.ttf'),
  [string]$Output='poppins-dimensions.json'
)
$ErrorActionPreference='Stop'
Add-Type -AssemblyName PresentationCore
$fontFile=Get-Item -LiteralPath $Font
$f=[System.Windows.Media.GlyphTypeface]::new([Uri]$fontFile.FullName)
if ($f.Weight.ToOpenTypeWeight() -ne 700 -or -not ($f.FamilyNames.Values -contains 'Poppins') -or $f.Style.ToString() -ne 'Normal') {throw 'Expected upright Poppins Bold TTF (700)'}
$glyphs=@{}
$culture=[Globalization.CultureInfo]::InvariantCulture
$codes=@(48..57)+@(32,46,99,109,105,110,176,8211,216,34,47,45,107,103,120)
foreach($c in $codes){
  $glyph=$f.CharacterToGlyphMap[[int]$c]
  if($null -eq $glyph -or $glyph -eq 0){throw "Missing glyph $c"}
  $w=[Math]::Round($f.AdvanceWidths[$glyph]*1000,3)
  if($c -eq 32){$glyphs["$c"]=@($w,0,0,0,0,'');continue}
  $outline=$f.GetGlyphOutline($glyph,1000,1000)
  $b=$outline.Bounds
  $path=$outline.ToString($culture) -replace '^F[01]\s*',''
  $path=[Regex]::Replace($path,'-?\d+(?:\.\d+)?(?:[Ee][+-]?\d+)?',{param($m) [Math]::Round([double]::Parse($m.Value,$culture),2).ToString('0.##',$culture)})
  $glyphs["$c"]=@($w,$b.Left,$b.Top,$b.Right,$b.Bottom,$path)
}
$data=[ordered]@{family='Poppins';weight=700;em=1000;fileHash=(Get-FileHash -LiteralPath $fontFile.FullName -Algorithm SHA256).Hash;chars=$glyphs}
$absoluteOutput=$ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($Output)
if(Test-Path -LiteralPath $absoluteOutput){throw 'Choose a new output file'}
[IO.File]::WriteAllText($absoluteOutput,($data|ConvertTo-Json -Depth 6 -Compress),[Text.UTF8Encoding]::new($false))
