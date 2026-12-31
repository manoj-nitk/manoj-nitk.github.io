# Builds the website: content/*.md + assets/ -> _site/
# Runs unchanged on Windows PowerShell 5.1 (your PC) and PowerShell 7 (GitHub Actions).
# Keep this file plain ASCII: Windows PowerShell misreads other characters here.
param([string]$SiteUrl = $env:SITE_URL)

$ErrorActionPreference = 'Stop'
Set-StrictMode -Version 2
$root    = $PSScriptRoot
$content = Join-Path $root 'content'
$out     = Join-Path $root '_site'
$utf8    = New-Object Text.UTF8Encoding $false
$errors  = New-Object Collections.Generic.List[string]
$SiteUrl = "$SiteUrl".TrimEnd('/')
$dot     = [string][char]0x00B7
$updated = [DateTime]::UtcNow.AddMinutes(330).ToString('d MMMM yyyy', [Globalization.CultureInfo]::InvariantCulture)   # India time

function Read-Lines($path) { ,[IO.File]::ReadAllLines($path) }
function Protect-Html([string]$s) { $s.Replace('&','&amp;').Replace('<','&lt;').Replace('>','&gt;').Replace('"','&quot;') }
function Get-Slug([string]$s) { ([regex]::Replace($s.ToLowerInvariant(), '[^a-z0-9]+', '-')).Trim('-') }

# Inline text: [label](url), **bold** and bare web addresses.
function Format-Inline([string]$s) {
  $sb = New-Object Text.StringBuilder; $pos = 0
  foreach ($m in [regex]::Matches($s, '\[([^\]]+)\]\(([^)\s]+)\)|\*\*(.+?)\*\*|https?://[^\s<>"]*[^\s<>".,;)]')) {
    [void]$sb.Append((Protect-Html $s.Substring($pos, $m.Index - $pos)))
    if ($m.Groups[1].Success)     { [void]$sb.Append('<a href="' + (Protect-Html $m.Groups[2].Value) + '">' + (Protect-Html $m.Groups[1].Value) + '</a>') }
    elseif ($m.Groups[3].Success) { [void]$sb.Append('<strong>' + (Protect-Html $m.Groups[3].Value) + '</strong>') }
    else { $u = Protect-Html $m.Value; [void]$sb.Append("<a href=""$u"">$u</a>") }
    $pos = $m.Index + $m.Length
  }
  [void]$sb.Append((Protect-Html $s.Substring($pos)))
  $sb.ToString()
}

# Splits a file into its "key: value" header and the text below it.
function Read-Page($path) {
  $lines = Read-Lines $path; $meta = @{ link = @() }; $start = 0
  if ($lines.Count -and $lines[0].Trim() -eq '---') {
    for ($i = 1; $i -lt $lines.Count -and $lines[$i].Trim() -ne '---'; $i++) {
      if ($lines[$i] -match '^\s*([A-Za-z_]+)\s*:\s*(.+?)\s*$') {
        if ($Matches[1] -eq 'link') { $meta.link += $Matches[2] } else { $meta[$Matches[1]] = $Matches[2] }
      } elseif ($lines[$i].Trim()) { $errors.Add("$(Split-Path $path -Leaf) line $($i+1): expected 'name: value'") }
    }
    if ($i -ge $lines.Count) { $errors.Add("$(Split-Path $path -Leaf): the header has no closing ---") }
    $start = $i + 1
  }
  $body = @(); if ($start -lt $lines.Count) { $body = $lines[$start..($lines.Count - 1)] }
  @{ meta = $meta; body = $body }
}

# --- Publications -----------------------------------------------------------
# One line each:  - Authors, "Title," venue, year. https://doi.org/... [indexing]
function Read-Publications([string]$file, [string]$type, [string]$label) {
  $year = ''; $n = 0
  foreach ($line in (Read-Lines (Join-Path $content "publications/$file"))) {
    $n++
    if ($line -match '^##\s+(.+?)\s*$') { $year = $Matches[1]; continue }
    if ($line -notmatch '^-\s+(.+?)\s*$') {
      if ($line.Trim() -and $line -notmatch '^#') { $errors.Add("publications/$file line ${n}: start each publication with '- '") }
      continue
    }
    $text = $Matches[1]
    $m = [regex]::Match($text, '^(.*?),?\s*"([^"]+)"\s*(.*)$')
    if (-not $m.Success) { $errors.Add("publications/$file line ${n}: put the title in straight double quotes"); continue }
    if (-not $year)      { $errors.Add("publications/$file line ${n}: add a '## year' heading above this publication"); continue }
    $rest = $m.Groups[3].Value; $url = ''; $index = ''
    $b = [regex]::Match($rest, '\s*\[([^\]]+)\]\s*$'); if ($b.Success) { $index = $b.Groups[1].Value; $rest = $rest.Substring(0, $b.Index) }
    $u = [regex]::Match($rest, '\s*(https?://\S+)');   if ($u.Success) { $url = $u.Groups[1].Value.TrimEnd('.', ','); $rest = $rest.Remove($u.Index, $u.Length) }
    [pscustomobject]@{ Year = $year; Type = $type; Label = $label; Authors = $m.Groups[1].Value
      Title = $m.Groups[2].Value.TrimEnd(',', ' '); Venue = $rest.Trim(); Url = $url; Index = $index }
  }
}

function Format-Publication($p) {
  $title = Protect-Html $p.Title
  if ($p.Url) { $title = '<a href="' + (Protect-Html $p.Url) + '">' + $title + '</a>' }
  $authors = (Protect-Html $p.Authors) -replace 'M\. V\. Manoj Kumar', '<strong>M. V. Manoj Kumar</strong>'
  $tag = $p.Label; if ($p.Index) { $tag += " $dot " + (Protect-Html $p.Index) }
  "<li data-type=""$($p.Type)""><p class=""pub-title"">$title</p><p>$authors</p><p>$(Protect-Html $p.Venue)</p><p class=""tag"">$tag</p></li>"
}

function Format-AllPublications {
  $h = New-Object Text.StringBuilder
  [void]$h.Append('<div class="filter" id="filter" hidden><label for="q">Search title, author, venue or year</label><input id="q" type="search" autocomplete="off"><div class="types" role="group" aria-label="Publication type">')
  [void]$h.Append("<button type=""button"" data-type="""" aria-pressed=""true"">All $($pubs.Count)</button>")
  foreach ($g in @(@('journal','Journal articles'), @('conference','Conference papers'), @('chapter','Book chapters'))) {
    $c = @($pubs | Where-Object { $_.Type -eq $g[0] }).Count
    [void]$h.Append("<button type=""button"" data-type=""$($g[0])"" aria-pressed=""false"">$($g[1]) $c</button>")
  }
  [void]$h.Append('</div><p id="count" role="status"></p></div>')
  $years = @($pubs | ForEach-Object { $_.Year } | Select-Object -Unique | Sort-Object { if ($_ -match '^\d{4}$') { -[int]$_ } else { 0 } })
  foreach ($y in $years) {
    [void]$h.Append("`n<section class=""row year"" id=""y-$(Get-Slug $y)""><h2>$(Protect-Html $y)</h2><ul class=""pubs"">")
    foreach ($p in $pubs) { if ($p.Year -eq $y) { [void]$h.Append("`n" + (Format-Publication $p)) } }
    [void]$h.Append('</ul></section>')
  }
  $h.ToString()
}

# --- Page text --------------------------------------------------------------
#   ## Section        ## Section {closed}  (folded until clicked)
#   ### Entry title | date or note
#   - bullet          every other line is its own paragraph
function Format-Body($lines) {
  $h = New-Object Text.StringBuilder
  $st = @{ section = $false; entry = $false; filled = $false; list = $false; closed = $false }
  $closeList    = { if ($st.list)  { [void]$h.Append('</ul>');  $st.list  = $false } }
  $closeEntry   = { . $closeList; if ($st.entry) { [void]$h.Append('</div>'); $st.entry = $false }; $st.filled = $false }
  $closeSection = { . $closeEntry; if ($st.closed) { [void]$h.Append('</details>'); $st.closed = $false }
                    if ($st.section) { [void]$h.Append("</div></section>"); $st.section = $false } }
  foreach ($raw in $lines) {
    $line = $raw.Trim()
    if (-not $line) { . $closeList; if ($st.filled) { . $closeEntry }; continue }   # a blank line ends an entry
    if ($line -match '^##\s+(.+)$') {
      $t = $Matches[1]; . $closeSection
      $fold = $t -match '\s*\{closed\}$'; $t = $t -replace '\s*\{closed\}$', ''
      [void]$h.Append("`n<section class=""row"" id=""$(Get-Slug $t)""><h2>$(Format-Inline $t)</h2><div>"); $st.section = $true
      if ($fold) { [void]$h.Append('<details><summary>Show the list</summary>'); $st.closed = $true }
    }
    elseif ($line -match '^###\s+(.+?)(?:\s+\|\s+(.+))?$') {
      $t = $Matches[1]; $when = ''; if ($Matches.ContainsKey(2)) { $when = $Matches[2] }
      . $closeEntry
      [void]$h.Append("`n<div class=""entry""><h3>$(Format-Inline $t)</h3>"); $st.entry = $true
      if ($when) { [void]$h.Append("<p class=""when"">$(Format-Inline $when)</p>") }
    }
    elseif ($line -match '^-\s+(.+)$') {
      $t = $Matches[1]
      $st.filled = $st.entry; if (-not $st.list) { [void]$h.Append('<ul>'); $st.list = $true }
      [void]$h.Append("<li>$(Format-Inline $t)</li>")
    }
    elseif ($line -eq '{{publications}}')  { . $closeSection; [void]$h.Append((Format-AllPublications)) }
    elseif ($line -eq '{{drift-figure}}')  { . $closeList; [void]$h.Append([IO.File]::ReadAllText((Join-Path $root 'assets/drift.svg'))) }
    elseif ($line -match '^\{\{recent-journals\s+(\d+)\}\}$') {
      $k = [int]$Matches[1]; . $closeList; [void]$h.Append('<ul class="pubs">')
      foreach ($p in @($pubs | Where-Object { $_.Type -eq 'journal' } | Select-Object -First $k)) { [void]$h.Append((Format-Publication $p)) }
      [void]$h.Append('</ul>')
    }
    elseif ($line -match '^\{\{') { $errors.Add("Unknown placeholder $line") }
    else {
      . $closeList; $st.filled = $st.entry
      $cls = ''; if ($line -match '^\[[^\]]+\]\([^)\s]+\)$' -and -not $st.entry) { $cls = ' class="more"' }
      [void]$h.Append("<p$cls>$(Format-Inline $line)</p>")
    }
  }
  . $closeSection
  $h.ToString()
}

function Format-Page([string]$file, [string]$title, [string]$desc, [string]$main) {
  $nav = ''
  foreach ($p in $pages) {
    $cur = ''; if ($p.File -eq $file) { $cur = ' aria-current="page"' }
    $nav += "<a href=""$($p.File)""$cur>$(Protect-Html $p.Title)</a>"
  }
  $head = ''
  if ($SiteUrl) {
    $loc = "$SiteUrl/"; if ($file -ne 'index.html') { $loc += $file }
    $head = "<link rel=""canonical"" href=""$loc""><meta property=""og:url"" content=""$loc""><meta property=""og:image"" content=""$SiteUrl/assets/photo.png"">"
  }
  if ($file -eq 'index.html') {
    $ld = [ordered]@{ '@context' = 'https://schema.org'; '@type' = 'Person'; name = $me.name; jobTitle = $me.role
      affiliation = [ordered]@{ '@type' = 'CollegeOrUniversity'; name = $me.institution }
      sameAs = @($me.link | ForEach-Object { ($_ -split '\s+\|\s+', 2)[1] }) }
    if ($SiteUrl) { $ld.url = "$SiteUrl/" }
    $head += '<script type="application/ld+json">' + ($ld | ConvertTo-Json -Compress -Depth 5).Replace('</', '<\/') + '</script>'
  }
  $base = ''; if ($file -eq '404.html') { $base = '<base href="/">' }
@"
<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">$base
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>$(Protect-Html $title)</title>
<meta name="description" content="$(Protect-Html $desc)">
<meta property="og:type" content="website"><meta property="og:title" content="$(Protect-Html $title)"><meta property="og:description" content="$(Protect-Html $desc)">
<meta name="color-scheme" content="light dark">
$head
<link rel="icon" href="assets/icon.svg" type="image/svg+xml">
<link rel="stylesheet" href="assets/style.css">
</head>
<body>
<a class="skip" href="#main">Skip to content</a>
<header class="wrap top"><a class="home" href="index.html">$(Protect-Html $me.short_name)</a><nav aria-label="Main">$nav</nav></header>
<main class="wrap" id="main">
$main
</main>
<footer class="wrap"><p><a href="mailto:$($me.email)">$($me.email)</a></p><p>Office $(Protect-Html $me.phone)</p><p>$(Protect-Html $me.address)</p><p>Updated $updated</p></footer>
<script src="assets/site.js" defer></script>
</body>
</html>
"@
}

# --- Build ------------------------------------------------------------------
$profileFile = Read-Page (Join-Path $content 'profile.md')
$me = $profileFile.meta
foreach ($k in 'name','short_name','role','institution','email','phone','address','description','metrics','metrics_note') {
  if (-not $me.ContainsKey($k)) { throw "content/profile.md is missing '${k}:'" }
}
$pubs  = @(Read-Publications 'journals.md' 'journal' 'Journal') + @(Read-Publications 'conferences.md' 'conference' 'Conference') + @(Read-Publications 'chapters.md' 'chapter' 'Chapter')
$pages = @(Get-ChildItem $content -Filter *.md | Where-Object { 'profile.md','home.md' -notcontains $_.Name } | ForEach-Object {
  $p = Read-Page $_.FullName; $o = 99; if ($p.meta.ContainsKey('order')) { $o = [int]$p.meta.order }
  $t = $_.BaseName; if ($p.meta.ContainsKey('title')) { $t = $p.meta.title } else { $errors.Add("$($_.Name) needs a 'title:' in its header") }
  $d = $me.description; if ($p.meta.ContainsKey('description')) { $d = $p.meta.description }
  [pscustomobject]@{ File = "$($_.BaseName).html"; Title = $t; Order = $o; Description = $d; Body = $p.body }
} | Sort-Object Order, Title)

if (Test-Path $out) { Remove-Item $out -Recurse -Force }
New-Item -ItemType Directory $out | Out-Null
Copy-Item (Join-Path $root 'assets') $out -Recurse

$links = ''
foreach ($l in $me.link) { $a = $l -split '\s+\|\s+', 2; $links += "<li><a href=""$(Protect-Html $a[1])"">$(Protect-Html $a[0])</a></li>" }
$intro = ''; foreach ($l in $profileFile.body) { if ($l.Trim()) { $intro += "<p>$(Format-Inline $l.Trim())</p>" } }
$hero = @"
<section class="hero"><div><h1>$(Protect-Html $me.name)</h1>
<p class="role">$(Protect-Html $me.role)<br>$(Protect-Html $me.institution)</p>
<div class="intro">$intro</div>
<p class="metrics">$(Protect-Html $me.metrics) <span>($(Protect-Html $me.metrics_note))</span></p>
<ul class="links"><li><a href="mailto:$($me.email)">Email</a></li>$links</ul></div>
<img src="assets/photo.png" width="275" height="283" alt="Portrait of $(Protect-Html $me.name)"></section>
"@
$html = [ordered]@{ 'index.html' = Format-Page 'index.html' $me.name $me.description ($hero + (Format-Body (Read-Page (Join-Path $content 'home.md')).body)) }
foreach ($p in $pages) { $html[$p.File] = Format-Page $p.File "$($p.Title) | $($me.name)" $p.Description ("<h1>$(Protect-Html $p.Title)</h1>" + (Format-Body $p.Body)) }
$html['404.html'] = Format-Page '404.html' "Page not found | $($me.name)" $me.description '<h1>Page not found</h1><p>This address does not match any page here. <a href="index.html">Go to the home page</a>.</p>'
foreach ($f in $html.Keys) { [IO.File]::WriteAllText((Join-Path $out $f), $html[$f], $utf8) }
if ($SiteUrl) {
  $locs = "<url><loc>$SiteUrl/</loc></url>"; foreach ($p in $pages) { $locs += "<url><loc>$SiteUrl/$($p.File)</loc></url>" }
  [IO.File]::WriteAllText((Join-Path $out 'sitemap.xml'), "<?xml version=""1.0"" encoding=""UTF-8""?><urlset xmlns=""http://www.sitemaps.org/schemas/sitemap/0.9"">$locs</urlset>", $utf8)
}

# Every link inside the site must lead somewhere, or the build stops.
foreach ($f in $html.Keys) {
  foreach ($m in [regex]::Matches($html[$f], '(?:href|src)="(?!https?:|mailto:|/)([^"#]*)(?:#([^"]+))?"')) {
    $target = $m.Groups[1].Value; if (-not $target) { $target = $f }
    if (-not (Test-Path (Join-Path $out $target))) { $errors.Add("${f}: link to missing file '$target'") }
    elseif ($m.Groups[2].Success -and $html.Contains($target) -and -not $html[$target].Contains("id=""$($m.Groups[2].Value)""")) { $errors.Add("${f}: link to missing section '$target#$($m.Groups[2].Value)'") }
  }
}
if ($errors.Count) {
  Write-Host "`nBuild stopped. Fix these and try again:" -ForegroundColor Red
  $errors | Select-Object -Unique | ForEach-Object { Write-Host "  $_" }
  exit 1
}
Write-Host "Built $($html.Count) pages and $($pubs.Count) publications into _site"
