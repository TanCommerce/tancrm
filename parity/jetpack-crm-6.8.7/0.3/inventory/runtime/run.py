"""Run the versioned reference in disposable, closed Docker containers."""
from hashlib import sha256
from pathlib import Path
import secrets, subprocess, sys, time

directory = Path(__file__).resolve().parent
wp = 'wordpress@sha256:4346c4597e9b531f8681d1263daf6b42e135755fba2dd44155a7963f09cc570a'
db = 'mariadb@sha256:f9c8e1499321d4fef75cd16828bfa6e64a108710ab50c27a27e27812f22afc24'
files = [('crm', 'fd55998ac7b2179ccc23d131f27dd030ad17bf36b41785e0c2cf3e4b1dffed6b'),
         ('woo', 'fc14c4f29b37ce23074bddd243784dcffdd4f991cfe87c24c2a5ff3278881455')]
if len(sys.argv) != 3:
    sys.exit('Supply the 6.8.7 CRM ZIP and 11.3.2 WooCommerce ZIP, in that order.')
archives = {}
for path, (key, digest) in zip(sys.argv[1:],files):
    data = Path(path).read_bytes()
    if sha256(data).hexdigest() != digest: sys.exit('Unexpected archive for ' + key)
    archives[key] = data

def docker(*args, data=None, capture=False, check=True):
    return subprocess.run(['docker',*args], check=check, input=data,
                          stdout=subprocess.PIPE if capture else None, timeout=165)
name = 'tancrm-check-' + secrets.token_hex(6)
database = name + '-db'
app = name + '-wp'
password = secrets.token_hex(24)
cleanup = []
try:
    docker('network','create','--internal',name,capture=True)
    cleanup.append(('network','rm',name))
    docker('run','-d','--name',database,'--network',name,'--network-alias','db',
           '--tmpfs','/var/lib/mysql:rw,size=512m','--memory','768m',
           '-e','MARIADB_RANDOM_ROOT_PASSWORD=1','-e','MARIADB_USER=fixture',
           '-e','MARIADB_DATABASE=wp','-e','MARIADB_PASSWORD='+password,db,capture=True)
    cleanup.append(('rm','-fv',database))
    docker('run','-d','--name',app,'--network',name,'--user','82:82',
           '--cap-drop=ALL','--security-opt=no-new-privileges','--read-only',
           '--tmpfs','/tmp:rw,nosuid,nodev,noexec,size=640m','--memory','1152m',
           '--pids-limit','80','-e','FIXTURE_PASSWORD='+password,'--entrypoint','sleep',
           wp,'600',capture=True)
    cleanup.append(('rm','-fv',app))
    def execute(*args,data=None):
        docker('exec','-i','-w','/tmp',app,*args,data=data)
    execute('sh','-ec','mkdir site && cp -R /usr/src/wordpress/. site/')
    for key,data in archives.items():
        execute('php','-r',"""$z = new ZipArchive;
            $f = 'input.zip';
            file_put_contents($f, file_get_contents('php://stdin'));
            if ($z->open($f) !== true || !$z->extractTo('site/wp-content/plugins')) exit(1);
            $z->close(); unlink($f);""",data=data)
    for f in ['wp-config.php','probe.php']:
        execute('sh','-ec','cat > site/'+f,data=(directory/f).read_bytes())
    for i in range(60):
        if docker('exec',database,'healthcheck.sh','--connect','--innodb_initialized',
                  capture=True,check=False).returncode == 0: break
        time.sleep(1)
    else: sys.exit('Database did not become ready.')
    for step in ['install','activate','contacts','woo_activate','initialize','orders','hpos']:
        print('---',step,flush=True)
        execute('php','-d','memory_limit=384M','site/probe.php',step)
finally:
    for args in reversed(cleanup):
        docker(*args,capture=True,check=False)
