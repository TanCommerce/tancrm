"""Match observed setting names to the three source ranges counted by audit.py."""
import json
from pathlib import Path
import re
import sys
from zipfile import ZipFile
from hashlib import sha256

crm, output = map(Path, sys.argv[1:])
if sha256(crm.read_bytes()).hexdigest() != 'fd55998ac7b2179ccc23d131f27dd030ad17bf36b41785e0c2cf3e4b1dffed6b':
    sys.exit('Unexpected CRM ZIP')
observations = output.read_text().splitlines()
def read(key):
    return [json.loads(line[len(key)+1:]) for line in observations if line.startswith(key+' ')]

ranges = [
    ('coreKeys', 'includes/ZeroBSCRM.Config.Init.php', 65, 456),
    ('wooKeys', 'modules/woo-sync/includes/jpcrm-woo-sync-default-settings.php', 1, 31),
    ('mailDefaultKeys', 'modules/mailpoet/includes/jpcrm-mailpoet-default-settings.php', 1, 24),
]
with ZipFile(crm) as archive:
    for key, path, first, last in ranges:
        lines = archive.read('zero-bs-crm/' + path).decode().splitlines()
        static = {m[1] for line in lines[first-1:last] if (m := re.match(r"^\t'([\w-]+)'\s*=>", line))}
        samples = read(key)
        if not samples:
            sys.exit('Missing reference observation for ' + key)
        for sample in samples:
            actual = set(sample)
            print(key, 'static', len(static), 'observed', len(actual),
                  'extra', sorted(actual-static), 'absent', sorted(static-actual))
print('Module toggles with no change or wrong final state',
      [key for key,(a,b,c) in read('toggleThenRestore')[0].items() if a==b or a!=c])
for key in ('quoteTemplateCount','mailSettingsInitialized','enabled','initialStatuses','mailDefaults','optionalModules','hookAndMigration','config'):
    print(key,read(key))
if len(read('replay')) != 6 or len(read('remainingTransaction')) != 6:
    sys.exit('Incomplete order run')
