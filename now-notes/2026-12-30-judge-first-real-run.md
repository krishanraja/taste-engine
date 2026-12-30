# The judge's first real run, and the limit that cut some answers off

Status: Krish asked for the judge's first real run on 30 December 2026 (GitHub run 52856423487). It filed 142 judgements (12 anchored, 65 partial, 21 unanchored, 44 set aside) and put 29 instructions in force. 24 of the 150 rows it asked the model about failed, so the run is recorded as failed. The answer limit was 2000 tokens and the model's own thinking counts toward it. It is now 16000, and a run records why each row failed, by class only. The prompt did not change, so nothing already judged is read again. The first run cost $1.74 for the judge.
Next: read the next scheduled `taste_daily` run and check that `judge_failed` is 0, or read its reason for the class.
North Star check (2026-12-30): holds.
