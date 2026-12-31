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
  $notes = @($p.Index -split '\s*;\s*' | Where-Object { $_ })
  $award = ''; if ($notes -contains 'Best paper award') { $award = '<span class="award">Best paper award</span>'; $notes = @($notes | Where-Object { $_ -ne 'Best paper award' }) }
  $tag = $award + $p.Label; if ($notes.Count) { $tag += " $dot " + (Protect-Html ($notes -join '; ')) }
  "<li data-type=""$($p.Type)""><p class=""pub-title"">$title</p><p>$authors</p><p>$(Protect-Html $p.Venue)</p><p class=""tag"">$tag</p></li>"
}

function Format-AllPublications {
  $h = New-Object Text.StringBuilder
  [void]$h.Append('<div class="filter" id="filter" hidden><label for="q">Search title, author, venue or year</label><input id="q" type="search" autocomplete="off"><div class="types" role="group" aria-label="Publication type">')
  [void]$h.Append("<button type=""button"" data-type="""" aria-pressed=""true"">All $($pubs.Count)</button>")
  foreach ($g in @(@('journal','Journal articles'), @('conference','Conference papers'), @('chapter','Book chapters'), @('preprint','Preprints'))) {
    $c = @($pubs | Where-Object { $_.Type -eq $g[0] }).Count
    [void]$h.Append("<button type=""button"" data-type=""$($g[0])"" aria-pressed=""false"">$($g[1]) $c</button>")
  }
  [void]$h.Append('</div><p id="count" role="status"></p></div>')
  $groups = @($pubs | Group-Object Year)
  $dated  = @($groups | Where-Object { $_.Name -match '^\d{4}$' } | Sort-Object { [int]$_.Name })
  $counts = @{}; foreach ($g in $groups) { $counts[$g.Name] = $g.Count }
  $max = ($dated | Measure-Object Count -Maximum).Maximum
  [void]$h.Append("<figure class=""by-year"" style=""--max:$max""><figcaption>Publications per year</figcaption><ol>")
  foreach ($y in ([int]$dated[0].Name)..([int]$dated[-1].Name)) {
    $n = 0; if ($counts.ContainsKey("$y")) { $n = $counts["$y"] }
    $peak = ''; if ($n -eq $max) { $peak = ' class="peak"' }
    if ($n) { [void]$h.Append("<li$peak><a href=""#y-$y"" data-year=""$y"" style=""--n:$n""><span class=""tip""><b>$n</b> in $y</span><span class=""bar""></span><span class=""yr"">$y</span></a></li>") }
    else    { [void]$h.Append("<li><span class=""none""><span class=""yr"">$y</span></span></li>") }
  }
  [void]$h.Append('</ol></figure>')
  $years = @($dated | ForEach-Object { $_.Name }); [array]::Reverse($years)
  $years += @($groups | Where-Object { $_.Name -notmatch '^\d{4}$' } | ForEach-Object { $_.Name })
  foreach ($y in $years) {
    [void]$h.Append("`n<section class=""row year"" id=""y-$(Get-Slug $y)""><h3>$(Protect-Html $y) <span class=""n"">$($counts[$y])</span></h3><ul class=""pubs"">")
    foreach ($p in $pubs) { if ($p.Year -eq $y) { [void]$h.Append("`n" + (Format-Publication $p)) } }
    [void]$h.Append('</ul></section>')
  }
  $h.ToString()
}
# --- Page text --------------------------------------------------------------
#   ## Section        ## Section {closed}  (folded until clicked)
#   ## Section {demo}  (dark band with the live concept drift figure)
#   ## Section {publications}  (every publication, with search and yearly chart)
#   ### Entry title | date or note
#   - bullet          every other line is its own paragraph
function Format-Body($lines) {
  $h = New-Object Text.StringBuilder
  $st = @{ section = $false; entry = $false; filled = $false; list = $false; closed = $false; demo = $false }
  $closeList    = { if ($st.list)  { [void]$h.Append('</ul>');  $st.list  = $false } }
  $closeEntry   = { . $closeList; if ($st.entry) { [void]$h.Append('</div>'); $st.entry = $false }; $st.filled = $false }
  $closeSection = { . $closeEntry; if ($st.closed) { [void]$h.Append('</details>'); $st.closed = $false }
                    if ($st.demo) { [void]$h.Append("</div>$(Get-DriftFigure)</div></section>"); $st.demo = $false; $st.section = $false }
                    if ($st.section) { [void]$h.Append("</div></section>"); $st.section = $false } }
  foreach ($raw in $lines) {
    $line = $raw.Trim()
    if (-not $line) { . $closeList; if ($st.filled) { . $closeEntry }; continue }   # a blank line ends an entry
    if ($line -match '^##\s+(.+)$') {
      $t = $Matches[1]; . $closeSection
      if ($t -match '^(.+?)\s*\{demo\}$') {
        [void]$h.Append("`n<section class=""band demo"" id=""$(Get-Slug $Matches[1])""><div class=""demo-grid""><div><h2>$(Format-Inline $Matches[1])</h2>"); $st.section = $true; $st.demo = $true; continue
      }
      if ($t -match '^(.+?)\s*\{publications\}$') {
        [void]$h.Append("`n<section id=""$(Get-Slug $Matches[1])""><h2 class=""part"">$(Format-Inline $Matches[1])</h2>$(Format-AllPublications)</section>"); continue
      }
      $fold = $t -match '\s*\{closed\}$'; $t = $t -replace '\s*\{closed\}$', ''
      [void]$h.Append("`n<section class=""row"" id=""$(Get-Slug $t)""><h2>$(Format-Inline $t)</h2><div>"); $st.section = $true
      if ($fold) { [void]$h.Append('<details><summary>Show the list</summary>'); $st.closed = $true }
    }
    elseif ($line -match '^###\s+(.+?)(?:\s+\|\s+(.+))?$') {
      $t = $Matches[1]; $when = ''; if ($Matches.ContainsKey(2)) { $when = $Matches[2] }
      . $closeEntry
      [void]$h.Append("`n<div class=""entry""><h3>$(Format-Inline $t)</h3>"); $st.entry = $true
      if ($when) {
        $now = ''; if ($when -match '^Since |present$|ongoing$') { $now = ' now' }
        [void]$h.Append("<p class=""when$now"">$(Format-Inline $when)</p>")
      }
    }
    elseif ($line -match '^-\s+(.+)$') {
      $t = $Matches[1]
      $st.filled = $st.entry; if (-not $st.list) { [void]$h.Append('<ul>'); $st.list = $true }
      [void]$h.Append("<li>$(Format-Inline $t)</li>")
    }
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

# Shown as a still picture without JavaScript; assets/drift.js replaces it with the playground.
function Get-DriftFigure {
  '<figure class="drift" id="drift"><div class="plot">' + [IO.File]::ReadAllText((Join-Path $root 'assets/drift.svg')) + '</div>' +
  '<figcaption>Simulated payments, generated in your browser.</figcaption></figure>'
}

# An Indian landline as a link that dials from a phone: 0824 2473424 -> tel:+918242473424
function Format-Phone([string]$number) {
  '<a href="tel:+91' + (($number -replace '\D', '') -replace '^0', '') + '">' + (Protect-Html $number) + '</a>'
}

# Tinted header of an inner page: title, one line of introduction, links to its sections.
function Format-Head([string]$title, [string]$intro, $body) {
  $h = "<div class=""band head""><div><h1>$(Protect-Html $title)</h1>"
  if ($intro) { $h += "<p class=""intro"">$(Format-Inline $intro)</p>" }
  $names = @($body | Where-Object { $_ -match '^##\s+' } | ForEach-Object { ($_ -replace '^##\s+', '') -replace '\s*\{\w+\}\s*$', '' })
  if ($names.Count -ge 4) {
    $h += '<nav class="toc" aria-label="On this page">'
    foreach ($n in $names) { $h += "<a href=""#$(Get-Slug $n)"">$(Protect-Html $n)</a>" }
    $h += '</nav>'
  }
  $h + '</div></div>'
}

# Adds a short content hash, so browsers never pair a new page with an old saved style or script.
function Get-AssetUrl([string]$name) {
  $hash = (Get-FileHash (Join-Path $root "assets/$name") -Algorithm SHA256).Hash.Substring(0, 8).ToLower()
  "assets/${name}?v=$hash"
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
  $js = 'site.js'; if ($file -eq 'index.html') { $js = 'drift.js' }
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
<link rel="icon" href="$(Get-AssetUrl 'icon.svg')" type="image/svg+xml">
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Archivo:wdth,wght@100..125,400..800&amp;family=Source+Serif+4:opsz,wght@8..60,400..700&amp;display=swap">
<link rel="stylesheet" href="$(Get-AssetUrl 'style.css')">
</head>
<body>
<a class="skip" href="#main">Skip to content</a>
<header class="top"><div class="wrap"><a class="home" href="index.html">$(Protect-Html $me.short_name)</a><nav aria-label="Main">$nav</nav></div></header>
<main id="main">
$main
</main>
<footer><div class="wrap"><div><p class="f-name">$(Protect-Html $me.name)</p><p>$(Protect-Html $me.address)</p></div><div><p><a href="mailto:$($me.email)">$($me.email)</a></p><p>Office phone $(Format-Phone $me.phone)</p><p>$(Protect-Html $me.office)</p></div><p class="updated">Updated $updated</p></div></footer>
<script src="$(Get-AssetUrl $js)" defer></script>
</body>
</html>
"@
}

# --- Build ------------------------------------------------------------------
$profileFile = Read-Page (Join-Path $content 'profile.md')
$me = $profileFile.meta
foreach ($k in 'name','short_name','role','institution','email','phone','office','address','description') {
  if (-not $me.ContainsKey($k)) { throw "content/profile.md is missing '${k}:'" }
}
$pubs  = @(Read-Publications 'journals.md' 'journal' 'Journal') + @(Read-Publications 'conferences.md' 'conference' 'Conference') + @(Read-Publications 'chapters.md' 'chapter' 'Chapter') + @(Read-Publications 'preprints.md' 'preprint' 'Preprint')
$pages = @(Get-ChildItem $content -Filter *.md | Where-Object { 'profile.md','home.md' -notcontains $_.Name } | ForEach-Object {
  $p = Read-Page $_.FullName; $o = 99; if ($p.meta.ContainsKey('order')) { $o = [int]$p.meta.order }
  $t = $_.BaseName; if ($p.meta.ContainsKey('title')) { $t = $p.meta.title } else { $errors.Add("$($_.Name) needs a 'title:' in its header") }
  $d = $me.description; if ($p.meta.ContainsKey('description')) { $d = $p.meta.description }
  $i = ''; if ($p.meta.ContainsKey('intro')) { $i = $p.meta.intro }
  [pscustomobject]@{ File = "$($_.BaseName).html"; Title = $t; Order = $o; Description = $d; Intro = $i; Body = $p.body }
} | Sort-Object Order, Title)

if (Test-Path $out) { Remove-Item $out -Recurse -Force }
New-Item -ItemType Directory $out | Out-Null
Copy-Item (Join-Path $root 'assets') $out -Recurse

$links = ''
foreach ($l in $me.link) { $a = $l -split '\s+\|\s+', 2; $links += "<li><a href=""$(Protect-Html $a[1])"">$(Protect-Html $a[0])</a></li>" }
$intro = ''; foreach ($l in $profileFile.body) { if ($l.Trim()) { $intro += "<p>$(Format-Inline $l.Trim())</p>" } }
$hero = @"
<section class="band hero"><div class="hero-grid"><div class="hero-text"><h1>$((Protect-Html $me.name) -replace ' (?=Kumar|M\.|V\.)', '&nbsp;' -replace 'Manoj&nbsp;', 'Manoj ')</h1>
<p class="role">$(Protect-Html $me.role)<br>$(Protect-Html $me.institution)</p>
<div class="intro">$intro</div>
<dl class="contact"><div><dt>Email</dt><dd><a href="mailto:$($me.email)">$($me.email)</a></dd></div><div><dt>Office phone</dt><dd>$(Format-Phone $me.phone)</dd></div><div><dt>Office</dt><dd>$(Protect-Html $me.office)</dd></div></dl></div>
<div class="photo"><img src="$(Get-AssetUrl 'photo.png')" width="275" height="283" alt="Portrait of $(Protect-Html $me.name)"></div></div></section>
<section class="profiles" aria-label="Profiles"><ul class="links">$links</ul></section>
"@
$html = [ordered]@{ 'index.html' = Format-Page 'index.html' $me.name $me.description ($hero + (Format-Body (Read-Page (Join-Path $content 'home.md')).body)) }
foreach ($p in $pages) { $html[$p.File] = Format-Page $p.File "$($p.Title) | $($me.name)" $p.Description ((Format-Head $p.Title $p.Intro $p.Body) + (Format-Body $p.Body)) }
$html['404.html'] = Format-Page '404.html' "Page not found | $($me.name)" $me.description ((Format-Head 'Page not found' 'This address does not match any page here. [Go to the home page](index.html).' @()))
foreach ($f in $html.Keys) { [IO.File]::WriteAllText((Join-Path $out $f), $html[$f], $utf8) }
# Old addresses keep working, including links to one year or section.
$moved = @{ 'publications.html' = 'research.html#publications' }
foreach ($f in $moved.Keys) {
  $page = ($moved[$f] -split '#')[0]
  [IO.File]::WriteAllText((Join-Path $out $f), "<!DOCTYPE html><html lang=""en""><head><meta charset=""utf-8""><title>$(Protect-Html $me.name)</title><meta name=""robots"" content=""noindex""><script>location.replace(location.hash ? '$page' + location.hash : '$($moved[$f])')</script><meta http-equiv=""refresh"" content=""0; url=$($moved[$f])""></head><body><p>This page has moved to <a href=""$($moved[$f])"">Research and Publications</a>.</p></body></html>", $utf8)
}
if ($SiteUrl) {
  $locs = "<url><loc>$SiteUrl/</loc></url>"; foreach ($p in $pages) { $locs += "<url><loc>$SiteUrl/$($p.File)</loc></url>" }
  [IO.File]::WriteAllText((Join-Path $out 'sitemap.xml'), "<?xml version=""1.0"" encoding=""UTF-8""?><urlset xmlns=""http://www.sitemaps.org/schemas/sitemap/0.9"">$locs</urlset>", $utf8)
}

# Every link inside the site must lead somewhere, or the build stops.
foreach ($f in $html.Keys) {
  foreach ($m in [regex]::Matches($html[$f], '(?:href|src)="(?!https?:|mailto:|tel:|/)([^"#?]*)(?:\?[^"#]*)?(?:#([^"]+))?"')) {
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
