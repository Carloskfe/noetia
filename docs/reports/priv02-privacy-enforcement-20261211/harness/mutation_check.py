"""PRIV-02: each case removes one enforcement rule; the API unit tests must notice. Run from the repository root; files are always restored."""
import re, subprocess, sys
A='services/api/src/'; P=A+'personas/persona-computer.service.ts'; C=A+'personas/personas.controller.ts'; U=A+'users/users.service.ts'
M=[
('V01-no-first-check',P,"    if (!(await this.takesPart(userId))) throw new InsightsOptOutError();\n    const [","    const ["),
('V02-no-check-at-write',P,"      if (!Array.isArray(still) || still.length === 0) throw new InsightsOptOutError();\n",""),
('V03-no-row-lock',P,'"allowInsights" = TRUE FOR SHARE`','"allowInsights" = TRUE`'),
('V04-unknown-means-yes',P,"rows[0]?.allowed === true;","rows[0]?.allowed !== false;"),
('V05-skip-counted-as-failure',P,"        if (err instanceof InsightsOptOutError) continue; // switched off since the list was read: skipped, not a failure\n",""),
('V06-admin-override',C,"    const persona = (await this.computer.takesPart(userId)) ? await this.personaRepo.findOneBy({ userId }) : null;","    const persona = await this.personaRepo.findOneBy({ userId });"),
('V07-admin-error-swallowed',C,"      if (err instanceof InsightsOptOutError) throw new ConflictException('This person does not take part in Noetia Insights');\n      throw err;","      if (err instanceof InsightsOptOutError) throw new ConflictException('This person does not take part in Noetia Insights');\n      return null;"),
('V08-opt-out-keeps-profile',U,"        await m.query(`DELETE FROM user_personas WHERE user_id = $1`, [id]);\n",""),
('V09-delete-outside-transaction',U,"      await this.dataSource.transaction(async (m) => {\n        await m.update(User, id, data);","      await this.repo.update(id, data);\n      await this.dataSource.transaction(async (m) => {"),
('V10-opt-in-deletes',U,"    if (data.allowInsights === false) {","    if (data.allowInsights !== undefined) {"),
('V11-admin-conflict-becomes-500',C,"      if (err instanceof InsightsOptOutError) throw new ConflictException","      if (err instanceof RangeError) throw new ConflictException"),
]
def jest():
    r=subprocess.run(['npx','--no-install','jest','--maxWorkers=2','tests/unit/personas','tests/unit/users'],cwd='services/api',capture_output=True,text=True,timeout=300); o=r.stdout+r.stderr
    m=re.search(r'^Tests:\s+(.*)$',o,re.M); return (m.group(1) if m else None), bool(re.search(r'error TS\d+',o))
if len(sys.argv)>1: M=[m for m in M if m[0].split('-')[0] in sys.argv[1:]]
for n,f,a,b in M: assert open(f).read().count(a)==1,(n,open(f).read().count(a))
base,_=jest()
if not base or 'failed' in base: sys.exit(f'unmodified code does not pass ({base})')
alive=[]
for n,f,a,b in M:
    keep=open(f).read()
    try:
        open(f,'w').write(keep.replace(a,b)); res,ts=jest(); k=re.search(r'(\d+) failed',res or '')
        out=f'killed ({k.group(1)})' if k and not ts else 'TS-ERROR' if ts else 'SURVIVED'
        if not k or ts: alive.append(n)
    finally: open(f,'w').write(keep)
    print(n,'=>',out,flush=True)
print(f'Result: {len(M)} mutants; not killed: {alive or "none"}')
