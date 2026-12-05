# AgentCore strict full scan — 2026-12-05

## Дүн ба хамрах хүрээ

- Ажилласан хүрээ: `/home/light/Projects/project/AgentCore`-ийн одоогийн local worktree; `strict` горим.
- Статик scanner 43 candidate гаргасан. Үүнээс 9 нь `.gitignore`-оор хассан `.test_private_artifacts/` доторх файлууд; deep scan ижил газраас 6 parse boundary олсон.
- Local deep scan: `LOCAL_ONLY`, 94 Python module, 188 internal import edge, 330 dependency entry, 2 exact duplicate candidate, 0 external request. Upstream package/version/advisory баталгаажуулалт хийгдээгүй.
- Ажил эхлэхэд 137 tracked файл modified байсан. Эцсийн шалгалтад EOL-ийг үл тоосон diff-д зөвхөн Express-ийн `usage_proxy.js`, `usage_proxy.test.js` харагдсан; өөрчлөлтүүд нь quote/style formatting бөгөөд логик өөрчлөлт ажиглагдаагүй. Бусад modified tracked замууд EOL whitespace-г үл тооцоход ижил.
- HEAD-ийн жишээ файлууд LF, worktree CRLF. `git diff --check` 48,216 whitespace diagnostic гаргаж exit 2 болсон.
- Python орчин: 3.14.10; repository зааварт 3.13.15 гэж заасан. `pytest` суулгагдаагүй.
- Python compile шалгалт PASS. Тестүүд орчны dependency-гээс шалтгаалан гүйцээгүй; TypeScript болон Express-ийн дүн доор байна.

## Гар аргаар баталгаажуулсан асуудлууд

### [M1] Artifact-ийн root хязгаар symlink-ээр тойрогдож болно

- Location          : `src/output/artifact_manager.py:71-80`
- Severity          : MEDIUM
- Class             : TEST FAILURE
- Root Cause proven : `_ensure_dir` зөвхөн `abspath`-аар lexical prefix шалгадаг; symlink-ийн бодит target-ийг шалгадаггүй.
- Root Cause hypoth. : Task path дахь өмнө үүссэн symlink artifact-ийг base directory-гээс гадуур бичүүлж болно.
- Confidence        : 0.99
- Impact            : Scope=artifact writes | Blast=base_dir-с гаднах файлууд | Timing=task path symlink болсон үед | Recovery=үүссэн гаднах файлыг шалгах
- Reproduce         : Түр сангийн доорх код symlink target руу бичиж байгааг давтан харуулна.
- Fix               : Canonical path-ийг resolve хийгээд `commonpath`-аар containment шалгах; symlink escape-ийг хориглох, regression test нэмэх.
- Re-validate       : `python -m pytest tests/test_private_artifacts.py -v`
- Expected / Actual : Symlink target-ийг татгалзаж гадна файл үүсгэхгүй / reproduction `False True` гаргаж, гадна файл үүссэн.
- Status            : STATIC-RISK
- Proposed by       : ai-agent
- Confirmed by      : PENDING
- Evidence          : Түр directory дээр шууд reproduction хийсэн; repository source файл өөрчлөгдөөгүй.
- Boundary Note     : Task path дахь symlink байх шаардлагатай; хэрэглэгчийн API-д халдах боломж нь тухайн замыг хэн хянаж байгаагаас хамаарна.

```python
from pathlib import Path
from tempfile import TemporaryDirectory
from src.output.artifact_manager import ArtifactManager
with TemporaryDirectory() as d:
    root=Path(d); base=root/'base'; outside=root/'outside'
    base.mkdir(); outside.mkdir(); (base/'task').symlink_to(outside, target_is_directory=True)
    result=Path(ArtifactManager(str(base)).write_text('task','probe.txt','probe'))
    print(result.resolve().is_relative_to(base.resolve()), (outside/'artifacts'/'probe.txt').exists())
```

### [M2] Budget-ийн Decimal утгууд сериалчлахдаа нарийвчлал алддаг

- Location          : `src/budget/state.py:95-104` (мөн `src/core/engine.py:472-474`, `540-542`)
- Severity          : MEDIUM
- Class             : TEST FAILURE
- Root Cause proven : `BudgetManager.to_dict()` `Decimal` мөнгөн дүнг `float` болгодог; engine usage/model history ч cost-уудыг `float` болгон manifest-д хадгалдаг.
- Root Cause hypoth. : Checkpoint-оос сэргээх үед нарийвчлалын алдагдал төсвийн зааг дээр дараагийн шийдвэрт нөлөөлж болно.
- Confidence        : 0.99
- Impact            : Scope=budget/checkpoint accounting | Blast=history ба resume manifest | Timing=serialize/resume үед | Recovery=provider record-той тулгах
- Reproduce         : `python -c "from decimal import Decimal; from src.budget.state import BudgetManager; b=BudgetManager(Decimal('10')); b.record_usage(Decimal('0.1234567890123456789')); print(b.to_dict()['used'])"`
- Fix               : Сериалчлах budget болон usage утгуудыг Decimal string хэлбэрээр хадгалж, checkpoint resume regression нэмэх.
- Re-validate       : `python -m pytest tests/test_context_and_costs.py tests/test_private_checkpoint_layout.py -v`
- Expected / Actual : `0.1234567890123456789` хадгалагдах / local reproduction `0.12345678901234568` буцаасан.
- Status            : STATIC-RISK
- Proposed by       : ai-agent
- Confirmed by      : PENDING
- Evidence          : Шууд local reproduction float type болон оронгийн алдагдлыг харуулсан.
- Boundary Note     : Төслийн заавар мөнгөн дүнг яг string-ээр хадгалахыг шаарддаг; provider-ийн бодит precision-ээс хамаарч бодит үр дагавар өөр.

### [M3] Full-scan ignored test artifact-уудыг хамруулж байна

- Location          : `src/full_scan.py:39` (`.gitignore:54`)
- Severity          : MEDIUM
- Class             : TEST FAILURE
- Root Cause proven : `_SKIP_DIRS` дотор `.test_private_artifacts` алга; scanner Git ignore дүрэм уншдаггүй.
- Root Cause hypoth. : Skip жагсаалтад ороогүй бусад ignored runtime сангууд scan-д нөлөөлж болзошгүй.
- Confidence        : 1.00
- Impact            : Scope=full-scan/deep-scan | Blast=false positive ба parse-boundary noise | Timing=artifact-ууд байгаа scan бүрт | Recovery=traversal scope-ийг засаж дахин ажиллуулах
- Reproduce         : `python -m src.cli full-scan --repo .`
- Fix               : `.test_private_artifacts` болон generated runtime сангуудыг хасах эсвэл gitignore-г хүндэтгэх; regression test нэмэх.
- Re-validate       : `python -m pytest tests/test_full_scan.py tests/test_deep_scan.py -v`
- Expected / Actual : Сонгосон source scope л report-д орох / 9 finding hidden artifact-уудаас гарч, deep scan 6 parse boundary тэндээс олсон.
- Status            : STATIC-RISK
- Proposed by       : ai-agent
- Confirmed by      : PENDING
- Evidence          : Strict/deep-scan JSON болон `.gitignore`-ийн мөр.
- Boundary Note     : Эдгээр нь tracked source биш, local ignored test output юм.

### [M4] TODO дүрэм өөрийн код болон тайлбарын үгийг finding болгож байна

- Location          : `src/full_scan.py:97-103`
- Severity          : LOW
- Class             : TEST FAILURE
- Root Cause proven : Scanner мөр бүрээс `TODO` substring хайдаг; checker-ийн өөрийн pattern болон Markdown тайлбарын `TODOs` үг энэ нөхцөлийг хангадаг.
- Root Cause hypoth. : Markdown дахь тайлбарын prose-ийг хэвээр хамруулбал ижил төрлийн хуурамч дохио үргэлжилнэ.
- Confidence        : 1.00
- Impact            : Scope=static triage | Blast=low-confidence findings | Timing=scan бүрт | Recovery=гараар ангилах
- Reproduce         : `python -m src.cli full-scan --repo .`
- Fix               : TODO-г кодын comment эсвэл task marker синтаксаар таньж, scanner-ийн pattern мөрүүдийг unresolved ажлын тэмдэг гэж тооцохгүй байх.
- Re-validate       : `python -m pytest tests/test_full_scan.py -v`
- Expected / Actual : Зөвхөн бодит unresolved marker гарах / `src/full_scan.py:97`, `:102`, `docs/AI_AGENT_ARCHITECTURE.md:39` гарсан.
- Status            : STATIC-RISK
- Proposed by       : ai-agent
- Confirmed by      : PENDING
- Evidence          : Generated report-ийн мөрүүд detector source болон docs wording-той таарч байна.
- Boundary Note     : Runtime гүйцэтгэлд нөлөөлөхгүй; статик triage-ийн чанарт нөлөөлнө.

### [M5] CRLF мөр төгсгөл tracked diff шалгалтыг унагаж байна

- Location          : `.github/workflows/test.yml:1` (жишээ; олон tracked файл)
- Severity          : MEDIUM
- Class             : ENV FAILURE
- Root Cause proven : 137 tracked файл эхлэхэд modified байсан; эцсийн EOL-ийг үл тоосон diff-д зөвхөн Express-ийн хоёр style-format өөрчлөлт үлдсэн. Түүвэр файлуудад HEAD LF, worktree CRLF; `git diff --check` 48,216 diagnostic гаргасан.
- Root Cause hypoth. : Editor эсвэл transfer хэрэгсэл committed LF файлуудыг CRLF болгосон байж болно.
- Confidence        : 0.98
- Impact            : Scope=tracked diff | Blast=source/docs/tests/workflow | Timing=одоогийн worktree | Recovery=өөрчлөлтийг хянаж байгаад LF болгох
- Reproduce         : `git diff --check`
- Fix               : Хэрэгтэй content өөрчлөлтөө шалгасны дараа зөвхөн нөлөөлсөн текст файлуудыг repository LF хэлбэрт нормчлох.
- Re-validate       : `git diff --check && git diff --quiet --ignore-space-at-eol`
- Expected / Actual : Зөвхөн утгатай diff, whitespace алдаагүй / exit 2, 48,216 diagnostic.
- Status            : BLOCKED
- Proposed by       : ai-agent
- Confirmed by      : PENDING
- Evidence          : Git status, EOL-ийг үл тоосон diff, `file` ба byte count шалгалт.
- Boundary Note     : Өмнөх dirty worktree-г хадгалсан; энэ scan-аар эх код болон мөр төгсгөлийг засч өөрчлөөгүй.

### [M6] Express credit жишээ binary floating-point ашиглаж байна

- Location          : `examples/backend/express/usage_proxy.js:42-45`, мөн `:94`, `:183`, `:241`
- Severity          : MEDIUM
- Class             : UNKNOWN
- Root Cause proven : Estimate, balance, provider cost нь JavaScript `Number` болж `parseFloat` болон subtraction-аар боловсруулагдана.
- Root Cause hypoth. : Олон жижиг charge хуримтлагдах эсвэл credit limit-ийн ойролцоо байх үед баланс, affordability зөрж болно.
- Confidence        : 0.95
- Impact            : Scope=Express credit-accounting demo | Blast=balance ба charge accuracy | Timing=decimal arithmetic | Recovery=ledger-ийг provider record-той тулгах
- Reproduce         : `node -e "console.log((parseFloat('0.3') - parseFloat('0.1')).toString())"`
- Fix               : Тогтмол scale-тэй валют бол integer minor unit, эсвэл provider amount болон balance-д Decimal arithmetic ашиглах.
- Re-validate       : `npm test --prefix examples/backend/express`
- Expected / Actual : Яг decimal баланс, affordability / Node `0.19999999999999998` хэвлэв.
- Status            : STATIC-RISK
- Proposed by       : ai-agent
- Confirmed by      : PENDING
- Evidence          : Эх кодын Number хөрвүүлэлт ба шууд Node arithmetic шалгалт.
- Boundary Note     : README энэ кодыг production billing биш demo гэж тэмдэглэсэн; SQLite тестүүд Windows native binary-ийн улмаас ажиллаагүй.

### [M7] Provider амжилтын дараах дотоод debit татгалзвал usage бүртгэгдэхгүй

- Location          : `examples/backend/express/usage_proxy.js:189-244`
- Severity          : MEDIUM
- Class             : UNKNOWN
- Root Cause proven : Estimate шалгасны дараа provider дууддаг; дараа нь provider cost-оор debit хийхэд `applyCharge` үлдэгдэл хүрэхгүй бол usage row бичихгүйгээр татгалздаг.
- Root Cause hypoth. : Provider cost estimate-ээс их байх эсвэл зэрэгцээ амжилттай request-үүд provider талд төлбөр үүсгээд дотоод debit бүтэлгүйтгэж болно.
- Confidence        : 0.93
- Impact            : Scope=provider ба local credit ledger | Blast=амжилттай provider request дотоод charge-гүй үлдэх | Timing=cost variance/concurrency | Recovery=provider request ID болон ledger-ийг тулгах
- Reproduce         : Provider stub амжилттай хариулж `usage.cost=0.10` өгөх; balance `0.05`, estimate `0.02` байхад upstream call-ийн дараа handler 402 буцааж, usage row үүсэхгүйг шалгах.
- Fix               : Provider дуудахаас өмнө дээд хэмжээг reserve/pre-authorize хийгээд transaction-аар settle/refund хийх, эсвэл амжилттай usage-д explicit reconciliation/debt state бичих.
- Re-validate       : HTTP provider-stub regression нэмээд `npm test --prefix examples/backend/express` ажиллуулах.
- Expected / Actual : Billable provider success бүр debit эсвэл reconciliation record-той / upstream call final debit-ээс өмнө явж, debit татгалзвал row үүсэхгүй.
- Status            : STATIC-RISK
- Proposed by       : ai-agent
- Confirmed by      : PENDING
- Evidence          : Preflight, provider call, transactional debit-ийн control-flow review; бодит provider дуудлага хийгдээгүй.
- Boundary Note     : Энэ demo placeholder endpoint ашигладаг, production гэж тэмдэглээгүй; бодит availability/billing шалгаагүй.

## Duplicate candidate ба эзэмшлийн хяналт

- `plugin/tests/test_plugin.py:30` ба `:117`: тусдаа unittest `TestCase`-уудын `setUp` бөгөөд тус тусын `TemporaryDirectory` lifecycle-ийг эзэмшдэг. Нэгтгэх шаардлагагүй, тус тусад нь үлдээв.
- `src/ingestion/structured.py:14` ба `src/ingestion/text.py:18`: ижил chunked SHA-256 file reader. Эзэмшлийг `src/ingestion`-ийн дундын helper авч болох ч `TextProcessor.compute_fingerprint` public method хэвээр үлдэх ёстой. PDF processor мөн ижил үйлдлийг өөр параметрийн нэрээр хийдэг. Одоогоор файл зөөгөөгүй.

## Баталгаажуулалт ба саад

- PASS: `python -m compileall -q src plugin feat examples/backend`.
- PASS: `node --check examples/backend/express/usage_proxy.js` болон `usage_proxy.test.js`.
- BLOCKED: focused pytest эхлээгүй; системийн Python 3.14.10-д `pytest` модуль алга. Зөвлөмжит орчин Python 3.13.15.
- BLOCKED: npm typecheck launcher `node_modules/.bin/tsc` permission denied. TypeScript-ийн `agentcore-types` package-ийг шууд `node`-оор build хийсэн; assistant build workspace `@agentcore/types` холбоос байхгүйгээс зогссон, MCP build хийгдээгүй.
- BLOCKED: Express test file SQLite native module ачаалах үед зогссон; файл Windows PE32+ байхад host Linux. Assertion ажиллаагүй.
- FAIL/ENV: `git diff --check` CRLF worktree-ээс шалтгаалж 48,216 diagnostic гаргасан.
- `npm audit`, GitHub/PyPI/OSV, release notes, Reddit шалгалт хийгээгүй. Upgrade санал гараагүй тул upstream research өргөжүүлээгүй; local deep scan 0 хүсэлттэй.
- Runtime/performance, license compatibility, provider availability/billing, AI synthesis баталгаажаагүй.

## Файлууд ба үлдсэн ажил

- Scan тайлангууд: `docs/2026-12-05/reports/strict/` болон `docs/2026-12-05/reports/deep-research/`.
- Энэ scan-аар source код засвар болон module move хийгдээгүй; тайлангийн artifact-ууд л нэмэгдсэн. Одоогийн dirty worktree өөрчлөлтүүд хэвээр.
- Дараагийн бүрэн validation-д заасан Python 3.13.15 орчин, pytest болон зөв платформын npm native dependency хэрэгтэй. Upstream branch-ийн хоёр commit тусдаа review хийгдээгүй.

## Автомат статик triage-ийн дэлгэрэнгүй

Автомат scanner-ийн 43 candidate-ийн мөр тус бүрийн анхны report-ийг доор хадгалав. Энэ жагсаалт broad `except`, test fixture дахь pattern match, ignored artifact зэрэг контекстийг дангаар нь баталгаажуулдаггүй.

Full Scan | root=/home/light/Projects/project/AgentCore | mode=strict | findings=43

### [1] Broad exception handler
- Location: .test_private_artifacts/full-scan/test_scan_reports_file_line_an0/sample.py:2
- Severity: MEDIUM
- Class: STATIC-RISK
- Root Cause proven: The code catches a broad exception class without visible classification.
- Root Cause hypoth.: The handler may intentionally be a boundary guard.
- Confidence: 0.58
- Impact: Scope=module | Blast=all callers | Timing=on failure | Recovery=manual review
- Reproduce: Get-Content .test_private_artifacts/full-scan/test_scan_reports_file_line_an0/sample.py | Select-Object -Skip 0 -First 8
- Fix: Catch the narrow exception types and preserve useful error context.
- Re-validate: python -m compileall .test_private_artifacts/full-scan/test_scan_reports_file_line_an0/sample.py
- Expected / Actual: No broad catch at this boundary / except Exception:
- Status: STATIC-RISK
- Proposed by: ai-agent
- Confirmed by: PENDING
- Evidence: static source evidence
- Boundary Note: 

### [2] Possible hardcoded secret
- Location: .test_private_artifacts/full-scan-output/2026-10-09/fast/report.md:14
- Severity: HIGH
- Class: STATIC-RISK
- Root Cause proven: A credential-like assignment is present in source.
- Root Cause hypoth.: The value may be a test/example value.
- Confidence: 0.72
- Impact: Scope=file | Blast=all readers | Timing=on next deploy | Recovery=rotate secret
- Reproduce: rg -n -i 'api[_-]?key|password|secret|token' .test_private_artifacts/full-scan-output/2026-10-09/fast/report.md
- Fix: Move the value to environment/secret storage and rotate any real credential.
- Re-validate: rg -n -i 'api[_-]?key|password|secret|token' .test_private_artifacts/full-scan-output/2026-10-09/fast/report.md
- Expected / Actual: No credential-like literal / [REDACTED credential-like assignment]
- Status: STATIC-RISK
- Proposed by: ai-agent
- Confirmed by: PENDING
- Evidence: static source evidence
- Boundary Note: Secret validity requires external credential review.

### [3] Possible hardcoded secret
- Location: .test_private_artifacts/full-scan-output/2026-10-09/fast/report.md:32
- Severity: HIGH
- Class: STATIC-RISK
- Root Cause proven: A credential-like assignment is present in source.
- Root Cause hypoth.: The value may be a test/example value.
- Confidence: 0.72
- Impact: Scope=file | Blast=all readers | Timing=on next deploy | Recovery=rotate secret
- Reproduce: rg -n -i 'api[_-]?key|password|secret|token' .test_private_artifacts/full-scan-output/2026-10-09/fast/report.md
- Fix: Move the value to environment/secret storage and rotate any real credential.
- Re-validate: rg -n -i 'api[_-]?key|password|secret|token' .test_private_artifacts/full-scan-output/2026-10-09/fast/report.md
- Expected / Actual: No credential-like literal / [REDACTED credential-like assignment]
- Status: STATIC-RISK
- Proposed by: ai-agent
- Confirmed by: PENDING
- Evidence: static source evidence
- Boundary Note: Secret validity requires external credential review.

### [4] Possible hardcoded secret
- Location: .test_private_artifacts/full-scan-output/2026-10-09/fast/report.md:50
- Severity: HIGH
- Class: STATIC-RISK
- Root Cause proven: A credential-like assignment is present in source.
- Root Cause hypoth.: The value may be a test/example value.
- Confidence: 0.72
- Impact: Scope=file | Blast=all readers | Timing=on next deploy | Recovery=rotate secret
- Reproduce: rg -n -i 'api[_-]?key|password|secret|token' .test_private_artifacts/full-scan-output/2026-10-09/fast/report.md
- Fix: Move the value to environment/secret storage and rotate any real credential.
- Re-validate: rg -n -i 'api[_-]?key|password|secret|token' .test_private_artifacts/full-scan-output/2026-10-09/fast/report.md
- Expected / Actual: No credential-like literal / [REDACTED credential-like assignment]
- Status: STATIC-RISK
- Proposed by: ai-agent
- Confirmed by: PENDING
- Evidence: static source evidence
- Boundary Note: Secret validity requires external credential review.

### [5] Broad exception handler
- Location: .test_private_artifacts/full-scan2/test_scan_reports_file_line_an0/sample.py:2
- Severity: MEDIUM
- Class: STATIC-RISK
- Root Cause proven: The code catches a broad exception class without visible classification.
- Root Cause hypoth.: The handler may intentionally be a boundary guard.
- Confidence: 0.58
- Impact: Scope=module | Blast=all callers | Timing=on failure | Recovery=manual review
- Reproduce: Get-Content .test_private_artifacts/full-scan2/test_scan_reports_file_line_an0/sample.py | Select-Object -Skip 0 -First 8
- Fix: Catch the narrow exception types and preserve useful error context.
- Re-validate: python -m compileall .test_private_artifacts/full-scan2/test_scan_reports_file_line_an0/sample.py
- Expected / Actual: No broad catch at this boundary / except Exception:
- Status: STATIC-RISK
- Proposed by: ai-agent
- Confirmed by: PENDING
- Evidence: static source evidence
- Boundary Note: 

### [6] Broad exception handler
- Location: .test_private_artifacts/tmp-commit/focused/test_scan_reports_file_line_an0/sample.py:2
- Severity: MEDIUM
- Class: STATIC-RISK
- Root Cause proven: The code catches a broad exception class without visible classification.
- Root Cause hypoth.: The handler may intentionally be a boundary guard.
- Confidence: 0.58
- Impact: Scope=module | Blast=all callers | Timing=on failure | Recovery=manual review
- Reproduce: Get-Content .test_private_artifacts/tmp-commit/focused/test_scan_reports_file_line_an0/sample.py | Select-Object -Skip 0 -First 8
- Fix: Catch the narrow exception types and preserve useful error context.
- Re-validate: python -m compileall .test_private_artifacts/tmp-commit/focused/test_scan_reports_file_line_an0/sample.py
- Expected / Actual: No broad catch at this boundary / except Exception:
- Status: STATIC-RISK
- Proposed by: ai-agent
- Confirmed by: PENDING
- Evidence: static source evidence
- Boundary Note: 

### [7] Broad exception handler
- Location: .test_private_artifacts/tmp-push/core/test_scan_reports_file_line_an0/sample.py:2
- Severity: MEDIUM
- Class: STATIC-RISK
- Root Cause proven: The code catches a broad exception class without visible classification.
- Root Cause hypoth.: The handler may intentionally be a boundary guard.
- Confidence: 0.58
- Impact: Scope=module | Blast=all callers | Timing=on failure | Recovery=manual review
- Reproduce: Get-Content .test_private_artifacts/tmp-push/core/test_scan_reports_file_line_an0/sample.py | Select-Object -Skip 0 -First 8
- Fix: Catch the narrow exception types and preserve useful error context.
- Re-validate: python -m compileall .test_private_artifacts/tmp-push/core/test_scan_reports_file_line_an0/sample.py
- Expected / Actual: No broad catch at this boundary / except Exception:
- Status: STATIC-RISK
- Proposed by: ai-agent
- Confirmed by: PENDING
- Evidence: static source evidence
- Boundary Note: 

### [8] Broad exception handler
- Location: .test_private_artifacts/tmp-push2/core/test_scan_reports_file_line_an0/sample.py:2
- Severity: MEDIUM
- Class: STATIC-RISK
- Root Cause proven: The code catches a broad exception class without visible classification.
- Root Cause hypoth.: The handler may intentionally be a boundary guard.
- Confidence: 0.58
- Impact: Scope=module | Blast=all callers | Timing=on failure | Recovery=manual review
- Reproduce: Get-Content .test_private_artifacts/tmp-push2/core/test_scan_reports_file_line_an0/sample.py | Select-Object -Skip 0 -First 8
- Fix: Catch the narrow exception types and preserve useful error context.
- Re-validate: python -m compileall .test_private_artifacts/tmp-push2/core/test_scan_reports_file_line_an0/sample.py
- Expected / Actual: No broad catch at this boundary / except Exception:
- Status: STATIC-RISK
- Proposed by: ai-agent
- Confirmed by: PENDING
- Evidence: static source evidence
- Boundary Note: 

### [9] Broad exception handler
- Location: .test_private_artifacts/tmp-x/core/test_scan_reports_file_line_an0/sample.py:2
- Severity: MEDIUM
- Class: STATIC-RISK
- Root Cause proven: The code catches a broad exception class without visible classification.
- Root Cause hypoth.: The handler may intentionally be a boundary guard.
- Confidence: 0.58
- Impact: Scope=module | Blast=all callers | Timing=on failure | Recovery=manual review
- Reproduce: Get-Content .test_private_artifacts/tmp-x/core/test_scan_reports_file_line_an0/sample.py | Select-Object -Skip 0 -First 8
- Fix: Catch the narrow exception types and preserve useful error context.
- Re-validate: python -m compileall .test_private_artifacts/tmp-x/core/test_scan_reports_file_line_an0/sample.py
- Expected / Actual: No broad catch at this boundary / except Exception:
- Status: STATIC-RISK
- Proposed by: ai-agent
- Confirmed by: PENDING
- Evidence: static source evidence
- Boundary Note: 

### [10] Unresolved implementation marker
- Location: docs/AI_AGENT_ARCHITECTURE.md:39
- Severity: LOW
- Class: STATIC-RISK
- Root Cause proven: The source contains an explicit follow-up marker.
- Root Cause hypoth.: It may be documentation rather than unfinished behavior.
- Confidence: 0.45
- Impact: Scope=file | Blast=unknown | Timing=unknown | Recovery=manual review
- Reproduce: rg -n 'TODO|FIXME' docs/AI_AGENT_ARCHITECTURE.md
- Fix: Resolve or document the marker.
- Re-validate: rg -n 'TODO|FIXME' docs/AI_AGENT_ARCHITECTURE.md
- Expected / Actual: No unresolved marker / | `search_text` | Find symbols, secrets, TODOs, and contracts | LOW |
- Status: STATIC-RISK
- Proposed by: ai-agent
- Confirmed by: PENDING
- Evidence: static source evidence
- Boundary Note: 

### [11] Broad exception handler
- Location: examples/backend/fastapi/usage_proxy.py:156
- Severity: MEDIUM
- Class: STATIC-RISK
- Root Cause proven: The code catches a broad exception class without visible classification.
- Root Cause hypoth.: The handler may intentionally be a boundary guard.
- Confidence: 0.58
- Impact: Scope=module | Blast=all callers | Timing=on failure | Recovery=manual review
- Reproduce: Get-Content examples/backend/fastapi/usage_proxy.py | Select-Object -Skip 153 -First 8
- Fix: Catch the narrow exception types and preserve useful error context.
- Re-validate: python -m compileall examples/backend/fastapi/usage_proxy.py
- Expected / Actual: No broad catch at this boundary / except Exception:
- Status: STATIC-RISK
- Proposed by: ai-agent
- Confirmed by: PENDING
- Evidence: static source evidence
- Boundary Note: 

### [12] Broad exception handler
- Location: feat/low_cost_skill/skill_low_cost.py:21
- Severity: MEDIUM
- Class: STATIC-RISK
- Root Cause proven: The code catches a broad exception class without visible classification.
- Root Cause hypoth.: The handler may intentionally be a boundary guard.
- Confidence: 0.58
- Impact: Scope=module | Blast=all callers | Timing=on failure | Recovery=manual review
- Reproduce: Get-Content feat/low_cost_skill/skill_low_cost.py | Select-Object -Skip 18 -First 8
- Fix: Catch the narrow exception types and preserve useful error context.
- Re-validate: python -m compileall feat/low_cost_skill/skill_low_cost.py
- Expected / Actual: No broad catch at this boundary / except Exception:
- Status: STATIC-RISK
- Proposed by: ai-agent
- Confirmed by: PENDING
- Evidence: static source evidence
- Boundary Note: 

### [13] Broad exception handler
- Location: feat/low_cost_skill/skill_low_cost.py:109
- Severity: MEDIUM
- Class: STATIC-RISK
- Root Cause proven: The code catches a broad exception class without visible classification.
- Root Cause hypoth.: The handler may intentionally be a boundary guard.
- Confidence: 0.58
- Impact: Scope=module | Blast=all callers | Timing=on failure | Recovery=manual review
- Reproduce: Get-Content feat/low_cost_skill/skill_low_cost.py | Select-Object -Skip 106 -First 8
- Fix: Catch the narrow exception types and preserve useful error context.
- Re-validate: python -m compileall feat/low_cost_skill/skill_low_cost.py
- Expected / Actual: No broad catch at this boundary / except Exception:
- Status: STATIC-RISK
- Proposed by: ai-agent
- Confirmed by: PENDING
- Evidence: static source evidence
- Boundary Note: 

### [14] Broad exception handler
- Location: feat/low_cost_skill/skill_low_cost.py:145
- Severity: MEDIUM
- Class: STATIC-RISK
- Root Cause proven: The code catches a broad exception class without visible classification.
- Root Cause hypoth.: The handler may intentionally be a boundary guard.
- Confidence: 0.58
- Impact: Scope=module | Blast=all callers | Timing=on failure | Recovery=manual review
- Reproduce: Get-Content feat/low_cost_skill/skill_low_cost.py | Select-Object -Skip 142 -First 8
- Fix: Catch the narrow exception types and preserve useful error context.
- Re-validate: python -m compileall feat/low_cost_skill/skill_low_cost.py
- Expected / Actual: No broad catch at this boundary / except Exception:
- Status: STATIC-RISK
- Proposed by: ai-agent
- Confirmed by: PENDING
- Evidence: static source evidence
- Boundary Note: 

### [15] Broad exception handler
- Location: plugin/scanner.py:195
- Severity: MEDIUM
- Class: STATIC-RISK
- Root Cause proven: The code catches a broad exception class without visible classification.
- Root Cause hypoth.: The handler may intentionally be a boundary guard.
- Confidence: 0.58
- Impact: Scope=module | Blast=all callers | Timing=on failure | Recovery=manual review
- Reproduce: Get-Content plugin/scanner.py | Select-Object -Skip 192 -First 8
- Fix: Catch the narrow exception types and preserve useful error context.
- Re-validate: python -m compileall plugin/scanner.py
- Expected / Actual: No broad catch at this boundary / except Exception:
- Status: STATIC-RISK
- Proposed by: ai-agent
- Confirmed by: PENDING
- Evidence: static source evidence
- Boundary Note: 

### [16] Unresolved implementation marker
- Location: src/full_scan.py:97
- Severity: LOW
- Class: STATIC-RISK
- Root Cause proven: The source contains an explicit follow-up marker.
- Root Cause hypoth.: It may be documentation rather than unfinished behavior.
- Confidence: 0.45
- Impact: Scope=file | Blast=unknown | Timing=unknown | Recovery=manual review
- Reproduce: rg -n 'TODO|FIXME' src/full_scan.py
- Fix: Resolve or document the marker.
- Re-validate: rg -n 'TODO|FIXME' src/full_scan.py
- Expected / Actual: No unresolved marker / if "TODO" in line or "FIXME" in line:
- Status: STATIC-RISK
- Proposed by: ai-agent
- Confirmed by: PENDING
- Evidence: static source evidence
- Boundary Note: 

### [17] Unresolved implementation marker
- Location: src/full_scan.py:102
- Severity: LOW
- Class: STATIC-RISK
- Root Cause proven: The source contains an explicit follow-up marker.
- Root Cause hypoth.: It may be documentation rather than unfinished behavior.
- Confidence: 0.45
- Impact: Scope=file | Blast=unknown | Timing=unknown | Recovery=manual review
- Reproduce: rg -n 'TODO|FIXME' src/full_scan.py
- Fix: Resolve or document the marker.
- Re-validate: rg -n 'TODO|FIXME' src/full_scan.py
- Expected / Actual: No unresolved marker / f"rg -n 'TODO|FIXME' {rel}", "Resolve or document the marker.", f"rg -n 'TODO|FIXME' {rel}",
- Status: STATIC-RISK
- Proposed by: ai-agent
- Confirmed by: PENDING
- Evidence: static source evidence
- Boundary Note: 

### [18] Broad exception handler
- Location: src/adaptive/store.py:205
- Severity: MEDIUM
- Class: STATIC-RISK
- Root Cause proven: The code catches a broad exception class without visible classification.
- Root Cause hypoth.: The handler may intentionally be a boundary guard.
- Confidence: 0.58
- Impact: Scope=module | Blast=all callers | Timing=on failure | Recovery=manual review
- Reproduce: Get-Content src/adaptive/store.py | Select-Object -Skip 202 -First 8
- Fix: Catch the narrow exception types and preserve useful error context.
- Re-validate: python -m compileall src/adaptive/store.py
- Expected / Actual: No broad catch at this boundary / except Exception:
- Status: STATIC-RISK
- Proposed by: ai-agent
- Confirmed by: PENDING
- Evidence: static source evidence
- Boundary Note: 

### [19] Broad exception handler
- Location: src/checkpoint/manager.py:69
- Severity: MEDIUM
- Class: STATIC-RISK
- Root Cause proven: The code catches a broad exception class without visible classification.
- Root Cause hypoth.: The handler may intentionally be a boundary guard.
- Confidence: 0.58
- Impact: Scope=module | Blast=all callers | Timing=on failure | Recovery=manual review
- Reproduce: Get-Content src/checkpoint/manager.py | Select-Object -Skip 66 -First 8
- Fix: Catch the narrow exception types and preserve useful error context.
- Re-validate: python -m compileall src/checkpoint/manager.py
- Expected / Actual: No broad catch at this boundary / except Exception:
- Status: STATIC-RISK
- Proposed by: ai-agent
- Confirmed by: PENDING
- Evidence: static source evidence
- Boundary Note: 

### [20] Broad exception handler
- Location: src/cli/main.py:259
- Severity: MEDIUM
- Class: STATIC-RISK
- Root Cause proven: The code catches a broad exception class without visible classification.
- Root Cause hypoth.: The handler may intentionally be a boundary guard.
- Confidence: 0.58
- Impact: Scope=module | Blast=all callers | Timing=on failure | Recovery=manual review
- Reproduce: Get-Content src/cli/main.py | Select-Object -Skip 256 -First 8
- Fix: Catch the narrow exception types and preserve useful error context.
- Re-validate: python -m compileall src/cli/main.py
- Expected / Actual: No broad catch at this boundary / except Exception:
- Status: STATIC-RISK
- Proposed by: ai-agent
- Confirmed by: PENDING
- Evidence: static source evidence
- Boundary Note: 

### [21] Broad exception handler
- Location: src/core/context_resolver.py:79
- Severity: MEDIUM
- Class: STATIC-RISK
- Root Cause proven: The code catches a broad exception class without visible classification.
- Root Cause hypoth.: The handler may intentionally be a boundary guard.
- Confidence: 0.58
- Impact: Scope=module | Blast=all callers | Timing=on failure | Recovery=manual review
- Reproduce: Get-Content src/core/context_resolver.py | Select-Object -Skip 76 -First 8
- Fix: Catch the narrow exception types and preserve useful error context.
- Re-validate: python -m compileall src/core/context_resolver.py
- Expected / Actual: No broad catch at this boundary / except Exception:
- Status: STATIC-RISK
- Proposed by: ai-agent
- Confirmed by: PENDING
- Evidence: static source evidence
- Boundary Note: 

### [22] Broad exception handler
- Location: src/core/context_resolver.py:103
- Severity: MEDIUM
- Class: STATIC-RISK
- Root Cause proven: The code catches a broad exception class without visible classification.
- Root Cause hypoth.: The handler may intentionally be a boundary guard.
- Confidence: 0.58
- Impact: Scope=module | Blast=all callers | Timing=on failure | Recovery=manual review
- Reproduce: Get-Content src/core/context_resolver.py | Select-Object -Skip 100 -First 8
- Fix: Catch the narrow exception types and preserve useful error context.
- Re-validate: python -m compileall src/core/context_resolver.py
- Expected / Actual: No broad catch at this boundary / except Exception:
- Status: STATIC-RISK
- Proposed by: ai-agent
- Confirmed by: PENDING
- Evidence: static source evidence
- Boundary Note: 

### [23] Broad exception handler
- Location: src/core/context_resolver.py:112
- Severity: MEDIUM
- Class: STATIC-RISK
- Root Cause proven: The code catches a broad exception class without visible classification.
- Root Cause hypoth.: The handler may intentionally be a boundary guard.
- Confidence: 0.58
- Impact: Scope=module | Blast=all callers | Timing=on failure | Recovery=manual review
- Reproduce: Get-Content src/core/context_resolver.py | Select-Object -Skip 109 -First 8
- Fix: Catch the narrow exception types and preserve useful error context.
- Re-validate: python -m compileall src/core/context_resolver.py
- Expected / Actual: No broad catch at this boundary / except Exception:
- Status: STATIC-RISK
- Proposed by: ai-agent
- Confirmed by: PENDING
- Evidence: static source evidence
- Boundary Note: 

### [24] Broad exception handler
- Location: src/core/context_resolver.py:135
- Severity: MEDIUM
- Class: STATIC-RISK
- Root Cause proven: The code catches a broad exception class without visible classification.
- Root Cause hypoth.: The handler may intentionally be a boundary guard.
- Confidence: 0.58
- Impact: Scope=module | Blast=all callers | Timing=on failure | Recovery=manual review
- Reproduce: Get-Content src/core/context_resolver.py | Select-Object -Skip 132 -First 8
- Fix: Catch the narrow exception types and preserve useful error context.
- Re-validate: python -m compileall src/core/context_resolver.py
- Expected / Actual: No broad catch at this boundary / except Exception:
- Status: STATIC-RISK
- Proposed by: ai-agent
- Confirmed by: PENDING
- Evidence: static source evidence
- Boundary Note: 

### [25] Broad exception handler
- Location: src/core/context_resolver.py:162
- Severity: MEDIUM
- Class: STATIC-RISK
- Root Cause proven: The code catches a broad exception class without visible classification.
- Root Cause hypoth.: The handler may intentionally be a boundary guard.
- Confidence: 0.58
- Impact: Scope=module | Blast=all callers | Timing=on failure | Recovery=manual review
- Reproduce: Get-Content src/core/context_resolver.py | Select-Object -Skip 159 -First 8
- Fix: Catch the narrow exception types and preserve useful error context.
- Re-validate: python -m compileall src/core/context_resolver.py
- Expected / Actual: No broad catch at this boundary / except Exception:
- Status: STATIC-RISK
- Proposed by: ai-agent
- Confirmed by: PENDING
- Evidence: static source evidence
- Boundary Note: 

### [26] Broad exception handler
- Location: src/core/engine.py:257
- Severity: MEDIUM
- Class: STATIC-RISK
- Root Cause proven: The code catches a broad exception class without visible classification.
- Root Cause hypoth.: The handler may intentionally be a boundary guard.
- Confidence: 0.58
- Impact: Scope=module | Blast=all callers | Timing=on failure | Recovery=manual review
- Reproduce: Get-Content src/core/engine.py | Select-Object -Skip 254 -First 8
- Fix: Catch the narrow exception types and preserve useful error context.
- Re-validate: python -m compileall src/core/engine.py
- Expected / Actual: No broad catch at this boundary / except Exception:
- Status: STATIC-RISK
- Proposed by: ai-agent
- Confirmed by: PENDING
- Evidence: static source evidence
- Boundary Note: 

### [27] Broad exception handler
- Location: src/core/engine.py:263
- Severity: MEDIUM
- Class: STATIC-RISK
- Root Cause proven: The code catches a broad exception class without visible classification.
- Root Cause hypoth.: The handler may intentionally be a boundary guard.
- Confidence: 0.58
- Impact: Scope=module | Blast=all callers | Timing=on failure | Recovery=manual review
- Reproduce: Get-Content src/core/engine.py | Select-Object -Skip 260 -First 8
- Fix: Catch the narrow exception types and preserve useful error context.
- Re-validate: python -m compileall src/core/engine.py
- Expected / Actual: No broad catch at this boundary / except Exception:
- Status: STATIC-RISK
- Proposed by: ai-agent
- Confirmed by: PENDING
- Evidence: static source evidence
- Boundary Note: 

### [28] Broad exception handler
- Location: src/core/notifications.py:37
- Severity: MEDIUM
- Class: STATIC-RISK
- Root Cause proven: The code catches a broad exception class without visible classification.
- Root Cause hypoth.: The handler may intentionally be a boundary guard.
- Confidence: 0.58
- Impact: Scope=module | Blast=all callers | Timing=on failure | Recovery=manual review
- Reproduce: Get-Content src/core/notifications.py | Select-Object -Skip 34 -First 8
- Fix: Catch the narrow exception types and preserve useful error context.
- Re-validate: python -m compileall src/core/notifications.py
- Expected / Actual: No broad catch at this boundary / except Exception:
- Status: STATIC-RISK
- Proposed by: ai-agent
- Confirmed by: PENDING
- Evidence: static source evidence
- Boundary Note: 

### [29] Broad exception handler
- Location: src/core/notifications.py:58
- Severity: MEDIUM
- Class: STATIC-RISK
- Root Cause proven: The code catches a broad exception class without visible classification.
- Root Cause hypoth.: The handler may intentionally be a boundary guard.
- Confidence: 0.58
- Impact: Scope=module | Blast=all callers | Timing=on failure | Recovery=manual review
- Reproduce: Get-Content src/core/notifications.py | Select-Object -Skip 55 -First 8
- Fix: Catch the narrow exception types and preserve useful error context.
- Re-validate: python -m compileall src/core/notifications.py
- Expected / Actual: No broad catch at this boundary / except Exception:
- Status: STATIC-RISK
- Proposed by: ai-agent
- Confirmed by: PENDING
- Evidence: static source evidence
- Boundary Note: 

### [30] Broad exception handler
- Location: src/core/notifications.py:65
- Severity: MEDIUM
- Class: STATIC-RISK
- Root Cause proven: The code catches a broad exception class without visible classification.
- Root Cause hypoth.: The handler may intentionally be a boundary guard.
- Confidence: 0.58
- Impact: Scope=module | Blast=all callers | Timing=on failure | Recovery=manual review
- Reproduce: Get-Content src/core/notifications.py | Select-Object -Skip 62 -First 8
- Fix: Catch the narrow exception types and preserve useful error context.
- Re-validate: python -m compileall src/core/notifications.py
- Expected / Actual: No broad catch at this boundary / except Exception:
- Status: STATIC-RISK
- Proposed by: ai-agent
- Confirmed by: PENDING
- Evidence: static source evidence
- Boundary Note: 

### [31] Broad exception handler
- Location: src/core/notifications.py:79
- Severity: MEDIUM
- Class: STATIC-RISK
- Root Cause proven: The code catches a broad exception class without visible classification.
- Root Cause hypoth.: The handler may intentionally be a boundary guard.
- Confidence: 0.58
- Impact: Scope=module | Blast=all callers | Timing=on failure | Recovery=manual review
- Reproduce: Get-Content src/core/notifications.py | Select-Object -Skip 76 -First 8
- Fix: Catch the narrow exception types and preserve useful error context.
- Re-validate: python -m compileall src/core/notifications.py
- Expected / Actual: No broad catch at this boundary / except Exception:
- Status: STATIC-RISK
- Proposed by: ai-agent
- Confirmed by: PENDING
- Evidence: static source evidence
- Boundary Note: 

### [32] Broad exception handler
- Location: src/core/notifications.py:104
- Severity: MEDIUM
- Class: STATIC-RISK
- Root Cause proven: The code catches a broad exception class without visible classification.
- Root Cause hypoth.: The handler may intentionally be a boundary guard.
- Confidence: 0.58
- Impact: Scope=module | Blast=all callers | Timing=on failure | Recovery=manual review
- Reproduce: Get-Content src/core/notifications.py | Select-Object -Skip 101 -First 8
- Fix: Catch the narrow exception types and preserve useful error context.
- Re-validate: python -m compileall src/core/notifications.py
- Expected / Actual: No broad catch at this boundary / except Exception:
- Status: STATIC-RISK
- Proposed by: ai-agent
- Confirmed by: PENDING
- Evidence: static source evidence
- Boundary Note: 

### [33] Broad exception handler
- Location: src/core/notifications.py:366
- Severity: MEDIUM
- Class: STATIC-RISK
- Root Cause proven: The code catches a broad exception class without visible classification.
- Root Cause hypoth.: The handler may intentionally be a boundary guard.
- Confidence: 0.58
- Impact: Scope=module | Blast=all callers | Timing=on failure | Recovery=manual review
- Reproduce: Get-Content src/core/notifications.py | Select-Object -Skip 363 -First 8
- Fix: Catch the narrow exception types and preserve useful error context.
- Re-validate: python -m compileall src/core/notifications.py
- Expected / Actual: No broad catch at this boundary / except Exception:
- Status: STATIC-RISK
- Proposed by: ai-agent
- Confirmed by: PENDING
- Evidence: static source evidence
- Boundary Note: 

### [34] Broad exception handler
- Location: src/ingestion/repository.py:54
- Severity: MEDIUM
- Class: STATIC-RISK
- Root Cause proven: The code catches a broad exception class without visible classification.
- Root Cause hypoth.: The handler may intentionally be a boundary guard.
- Confidence: 0.58
- Impact: Scope=module | Blast=all callers | Timing=on failure | Recovery=manual review
- Reproduce: Get-Content src/ingestion/repository.py | Select-Object -Skip 51 -First 8
- Fix: Catch the narrow exception types and preserve useful error context.
- Re-validate: python -m compileall src/ingestion/repository.py
- Expected / Actual: No broad catch at this boundary / except Exception:
- Status: STATIC-RISK
- Proposed by: ai-agent
- Confirmed by: PENDING
- Evidence: static source evidence
- Boundary Note: 

### [35] Broad exception handler
- Location: src/ingestion/repository.py:65
- Severity: MEDIUM
- Class: STATIC-RISK
- Root Cause proven: The code catches a broad exception class without visible classification.
- Root Cause hypoth.: The handler may intentionally be a boundary guard.
- Confidence: 0.58
- Impact: Scope=module | Blast=all callers | Timing=on failure | Recovery=manual review
- Reproduce: Get-Content src/ingestion/repository.py | Select-Object -Skip 62 -First 8
- Fix: Catch the narrow exception types and preserve useful error context.
- Re-validate: python -m compileall src/ingestion/repository.py
- Expected / Actual: No broad catch at this boundary / except Exception:
- Status: STATIC-RISK
- Proposed by: ai-agent
- Confirmed by: PENDING
- Evidence: static source evidence
- Boundary Note: 

### [36] Broad exception handler
- Location: src/ingestion/repository.py:101
- Severity: MEDIUM
- Class: STATIC-RISK
- Root Cause proven: The code catches a broad exception class without visible classification.
- Root Cause hypoth.: The handler may intentionally be a boundary guard.
- Confidence: 0.58
- Impact: Scope=module | Blast=all callers | Timing=on failure | Recovery=manual review
- Reproduce: Get-Content src/ingestion/repository.py | Select-Object -Skip 98 -First 8
- Fix: Catch the narrow exception types and preserve useful error context.
- Re-validate: python -m compileall src/ingestion/repository.py
- Expected / Actual: No broad catch at this boundary / except Exception:
- Status: STATIC-RISK
- Proposed by: ai-agent
- Confirmed by: PENDING
- Evidence: static source evidence
- Boundary Note: 

### [37] Broad exception handler
- Location: src/mcp/server.py:177
- Severity: MEDIUM
- Class: STATIC-RISK
- Root Cause proven: The code catches a broad exception class without visible classification.
- Root Cause hypoth.: The handler may intentionally be a boundary guard.
- Confidence: 0.58
- Impact: Scope=module | Blast=all callers | Timing=on failure | Recovery=manual review
- Reproduce: Get-Content src/mcp/server.py | Select-Object -Skip 174 -First 8
- Fix: Catch the narrow exception types and preserve useful error context.
- Re-validate: python -m compileall src/mcp/server.py
- Expected / Actual: No broad catch at this boundary / except Exception:
- Status: STATIC-RISK
- Proposed by: ai-agent
- Confirmed by: PENDING
- Evidence: static source evidence
- Boundary Note: 

### [38] Possible hardcoded secret
- Location: tests/test_deep_scan.py:51
- Severity: HIGH
- Class: STATIC-RISK
- Root Cause proven: A credential-like assignment is present in source.
- Root Cause hypoth.: The value may be a test/example value.
- Confidence: 0.72
- Impact: Scope=file | Blast=all readers | Timing=on next deploy | Recovery=rotate secret
- Reproduce: rg -n -i 'api[_-]?key|password|secret|token' tests/test_deep_scan.py
- Fix: Move the value to environment/secret storage and rotate any real credential.
- Re-validate: rg -n -i 'api[_-]?key|password|secret|token' tests/test_deep_scan.py
- Expected / Actual: No credential-like literal / [REDACTED credential-like assignment]
- Status: STATIC-RISK
- Proposed by: ai-agent
- Confirmed by: PENDING
- Evidence: static source evidence
- Boundary Note: Secret validity requires external credential review.

### [39] Broad exception handler
- Location: tests/test_full_scan.py:11
- Severity: MEDIUM
- Class: STATIC-RISK
- Root Cause proven: The code catches a broad exception class without visible classification.
- Root Cause hypoth.: The handler may intentionally be a boundary guard.
- Confidence: 0.58
- Impact: Scope=module | Blast=all callers | Timing=on failure | Recovery=manual review
- Reproduce: Get-Content tests/test_full_scan.py | Select-Object -Skip 8 -First 8
- Fix: Catch the narrow exception types and preserve useful error context.
- Re-validate: python -m compileall tests/test_full_scan.py
- Expected / Actual: No broad catch at this boundary / source.write_text("def run():\n    except Exception:\n        pass\n", encoding="utf-8")
- Status: STATIC-RISK
- Proposed by: ai-agent
- Confirmed by: PENDING
- Evidence: static source evidence
- Boundary Note: 

### [40] Broad exception handler
- Location: tests/test_full_scan.py:26
- Severity: MEDIUM
- Class: STATIC-RISK
- Root Cause proven: The code catches a broad exception class without visible classification.
- Root Cause hypoth.: The handler may intentionally be a boundary guard.
- Confidence: 0.58
- Impact: Scope=module | Blast=all callers | Timing=on failure | Recovery=manual review
- Reproduce: Get-Content tests/test_full_scan.py | Select-Object -Skip 23 -First 8
- Fix: Catch the narrow exception types and preserve useful error context.
- Re-validate: python -m compileall tests/test_full_scan.py
- Expected / Actual: No broad catch at this boundary / source.write_text("except Exception:\n    pass\n", encoding="utf-8")
- Status: STATIC-RISK
- Proposed by: ai-agent
- Confirmed by: PENDING
- Evidence: static source evidence
- Boundary Note: 

### [41] Possible hardcoded secret
- Location: tests/test_multi_provider_adapter.py:14
- Severity: HIGH
- Class: STATIC-RISK
- Root Cause proven: A credential-like assignment is present in source.
- Root Cause hypoth.: The value may be a test/example value.
- Confidence: 0.72
- Impact: Scope=file | Blast=all readers | Timing=on next deploy | Recovery=rotate secret
- Reproduce: rg -n -i 'api[_-]?key|password|secret|token' tests/test_multi_provider_adapter.py
- Fix: Move the value to environment/secret storage and rotate any real credential.
- Re-validate: rg -n -i 'api[_-]?key|password|secret|token' tests/test_multi_provider_adapter.py
- Expected / Actual: No credential-like literal / [REDACTED credential-like assignment]
- Status: STATIC-RISK
- Proposed by: ai-agent
- Confirmed by: PENDING
- Evidence: static source evidence
- Boundary Note: Secret validity requires external credential review.

### [42] Possible hardcoded secret
- Location: tests/test_multi_provider_adapter.py:15
- Severity: HIGH
- Class: STATIC-RISK
- Root Cause proven: A credential-like assignment is present in source.
- Root Cause hypoth.: The value may be a test/example value.
- Confidence: 0.72
- Impact: Scope=file | Blast=all readers | Timing=on next deploy | Recovery=rotate secret
- Reproduce: rg -n -i 'api[_-]?key|password|secret|token' tests/test_multi_provider_adapter.py
- Fix: Move the value to environment/secret storage and rotate any real credential.
- Re-validate: rg -n -i 'api[_-]?key|password|secret|token' tests/test_multi_provider_adapter.py
- Expected / Actual: No credential-like literal / [REDACTED credential-like assignment]
- Status: STATIC-RISK
- Proposed by: ai-agent
- Confirmed by: PENDING
- Evidence: static source evidence
- Boundary Note: Secret validity requires external credential review.

### [43] Possible hardcoded secret
- Location: tests/test_multi_provider_adapter.py:16
- Severity: HIGH
- Class: STATIC-RISK
- Root Cause proven: A credential-like assignment is present in source.
- Root Cause hypoth.: The value may be a test/example value.
- Confidence: 0.72
- Impact: Scope=file | Blast=all readers | Timing=on next deploy | Recovery=rotate secret
- Reproduce: rg -n -i 'api[_-]?key|password|secret|token' tests/test_multi_provider_adapter.py
- Fix: Move the value to environment/secret storage and rotate any real credential.
- Re-validate: rg -n -i 'api[_-]?key|password|secret|token' tests/test_multi_provider_adapter.py
- Expected / Actual: No credential-like literal / [REDACTED credential-like assignment]
- Status: STATIC-RISK
- Proposed by: ai-agent
- Confirmed by: PENDING
- Evidence: static source evidence
- Boundary Note: Secret validity requires external credential review.
