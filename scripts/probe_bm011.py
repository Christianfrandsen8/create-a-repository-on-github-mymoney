"""Temporary probe: posts the BM011 selection and prints what comes back."""
import http.cookiejar, re, sys, urllib.parse, urllib.request

B = 'https://rkr.statistikbank.dk/statbank5a'
jar = http.cookiejar.CookieJar()
op = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(jar))
html = op.open(f'{B}/SelectVarVal/Define.asp?MainTable=BM011&PLanguage=0&PXSId=0').read().decode('latin-1')
fields = re.findall(r'<INPUT TYPE="hidden" NAME="([^"]*)" (?:ID="[^"]*" )?VALUE="([^"]*)"', html, re.I)
form_start = html.upper().index('<FORM NAME="MAIN"')
hidden = [(k, v) for k, v in re.findall(r'<INPUT TYPE="hidden" NAME="([^"]*)" (?:ID="[^"]*" )?VALUE="([^"]*)"', html[form_start:], re.I)]
data = hidden + [('TS', 'ShowTable'), ('var1', '2100'), ('var2', '2'), ('var3', 'REAL'), ('var3', 'UDBUD')]
data = [(k, v) for k, v in data if k != 'TS' or v]
for q in ['2026K2', '2026K1', '2025K4', '2025K3']:
    data.append(('var4', q))
body = urllib.parse.urlencode(data, encoding='latin-1').encode()
r = op.open(urllib.request.Request(f'{B}/SelectVarVal/saveselections.asp', data=body))
out = r.read().decode('latin-1')
print('URL', r.geturl(), len(out))
print(re.sub(r'\s+', ' ', re.sub(r'<script.*?</script>|<style.*?</style>', '', out, flags=re.S))[:200])
cells = re.findall(r'<t[hd][^>]*>(.*?)</t[hd]>', out, re.S | re.I)
print([re.sub(r'<[^>]+>|&nbsp;', ' ', c).strip() for c in cells][:80])
print(re.findall(r'(?:href|src|action)="([^"]*(?:csv|download|Gem|save|pivot|selectout)[^"]*)"', out, re.I)[:20])
