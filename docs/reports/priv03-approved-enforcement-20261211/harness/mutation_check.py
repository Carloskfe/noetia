"""PRIV-03: each case removes one enforcement rule; the unit tests must notice. Run from the repository root; files are always restored.
TS errors are reported separately from killed mutants (a mutant the compiler rejects says nothing about the tests)."""
import re, subprocess, sys
A='services/api/src/'; W='services/web/'
FS=A+'fragments/fragments.service.ts'; FC=A+'fragments/fragments.controller.ts'; SC=A+'sharing/sharing.controller.ts'; AS=A+'authors/authors.service.ts'
PT=W+'components/PrivacyTab.tsx'; EN=W+'lib/i18n/en.ts'
API=['tests/unit/fragments','tests/unit/sharing/sharing.controller.spec.ts','tests/unit/authors']
WEB=['tests/unit/components/PrivacyTab.spec.tsx']
M=[
('P01-tags-for-everyone','api',FS,"const themes = takesPart ? this.tagger.tag(dto.text) : [];","const themes = this.tagger.tag(dto.text);"),
('P02-event-for-everyone','api',FS,"    if (!takesPart) return saved;\n",""),
('P03-loose-boolean','api',FS,"const takesPart = insights === true;","const takesPart = !!insights;"),
('P04-controller-default-yes','api',FC,"req.user.allowInsights === true);","req.user.allowInsights !== false);"),
('P05-share-counted-for-everyone','api',SC,"    if (req.user.allowInsights === true) {\n      book.shareCount","    if (true) {\n      book.shareCount"),
('P06-share-loose-boolean','api',SC,"    if (req.user.allowInsights === true) {\n      book.shareCount","    if (req.user.allowInsights !== false) {\n      book.shareCount"),
('P07-share-not-done-when-out','api',SC,"    if (req.user.allowInsights === true) {\n      book.shareCount","    if (req.user.allowInsights !== true) throw new Error('x');\n    {\n      book.shareCount"),
('P08-author-counts-everyone','api',AS,"where: { bookId: book.id, user: { allowInsights: true } }","where: { bookId: book.id }"),
('P09-hidden-switch-shown','web',PT,"  const socialItems: { key: PrivacyKey; label: string; desc: string }[] = [\n","  const socialItems: { key: PrivacyKey; label: string; desc: string }[] = [\n    { key: 'shareLibrary', label: t.privacy.library, desc: t.privacy.libraryDesc },\n"),
('P10-profile-switch-hidden','web',PT,"    { key: 'shareProfile',         label: t.privacy.shareProfile,     desc: t.privacy.shareProfileDesc },\n",""),
('P11-old-copy-back','web',EN,"Switch it off to stay out of both.","Disable to opt out of all analytics."),
]
def jest(kind):
    cwd,paths=('services/api',API) if kind=='api' else ('services/web',WEB)
    r=subprocess.run(['npx','--no-install','jest','--runInBand',*paths],cwd=cwd,capture_output=True,text=True,timeout=600); o=r.stdout+r.stderr
    m=re.search(r'^Tests:\s+(.*)$',o,re.M); return (m.group(1) if m else None), bool(re.search(r'error TS\d+',o))
if len(sys.argv)>1: M=[m for m in M if m[0].split('-')[0] in sys.argv[1:]]
for n,k,f,a,b in M: assert open(f).read().count(a)==1,(n,open(f).read().count(a))
for kind in sorted({m[1] for m in M}):
    base,_=jest(kind)
    if not base or 'failed' in base: sys.exit(f'unmodified {kind} code does not pass ({base})')
    print(f'baseline {kind}: {base}',flush=True)
alive=[];tserr=[]
for n,kind,f,a,b in M:
    keep=open(f).read()
    try:
        open(f,'w').write(keep.replace(a,b)); res,ts=jest(kind); k=re.search(r'(\d+) failed',res or '')
        if ts: out='TS-ERROR'; tserr.append(n)
        elif k: out=f'killed ({k.group(1)} failed)'
        else: out=f'SURVIVED ({res})'; alive.append(n)
    finally: open(f,'w').write(keep)
    print(n,'=>',out,flush=True)
print(f'Result: {len(M)} mutants; killed {len(M)-len(alive)-len(tserr)}; compile-rejected {tserr or "none"}; not killed: {alive or "none"}')
