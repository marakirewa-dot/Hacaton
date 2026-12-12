"""Rebuild the four AI Studio uploads and the offline setup page. Run with Python 3 and Node.js."""
from base64 import b64encode
from html import escape
from pathlib import Path
from zipfile import ZipFile, ZIP_DEFLATED
import json
import re
import subprocess


HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
OUT = ROOT / 'outputs' / 'yandex-ai-studio'
SKILLS = HERE / 'skills'
NAMES = ['brief-interview', 'service-routing', 'acrkk-match', 'pilot-brief']


def read(path):
    return path.read_text(encoding='utf-8')


def catalog():
    # Use the same membership filter and single-service matches as the site.
    # Only export public fields needed by the agent. No contacts or lead records.
    script = """
      import {members, topics, catalogInfo, rankCompanies, publicProfile, serviceDocuments} from './lib/matching.mjs';
      import {dictionary} from './lib/dictionary.mjs';
      const services=serviceDocuments();
      const routing=services.map(({serviceId,topicIds,questions})=>{
        const entry=dictionary.services.find(item=>item.id===serviceId);
        if (!entry) throw Error('Missing dictionary entry: '+serviceId);
        return {...entry,topicIds,questions};
      });
      const byService = topics.map(({id, label}) => [id, label, rankCompanies({}, [id])
        .map(c => [c.id, c.criteria[0].partial])]);
      const cards = members.map(c => ({id:c.id, name:c.name, task:c.task, skills:c.skills,
        industries:c.industries, note:c.qualification_note,
        url:publicProfile(c).profileUrl}));
      console.log(JSON.stringify({byService, cards, date:catalogInfo.asOf, services,
        dictionary:{...dictionary,services:routing}}));
    """
    raw = subprocess.check_output(['node', '--input-type=module', '-e', script], cwd=ROOT)
    data = json.loads(raw.decode('utf-8'))
    cards = {c['id']: c for c in data['cards']}
    day = '.'.join(reversed(data['date'].split('-')))
    routing = read(SKILLS / 'service-routing' / 'SKILL.md')
    assert set(re.findall(r'^\| ([a-zA-Z]+) \|', routing, re.M)) == {t[0] for t in data['byService']}
    lookup = SKILLS / 'service-routing' / 'references' / 'semantic-dictionary.json'
    lookup.parent.mkdir(parents=True, exist_ok=True)
    lookup.write_text(json.dumps(data['dictionary'], ensure_ascii=False, indent=2)+'\n', encoding='utf-8', newline='\n')
    index = ['# Участники АЦРКК', '',
             f'Срез каталога проекта «Код внедрения» от {day}. '
             f'Число участников — {len(cards)}. Сведения из карточек могут измениться.',
             'В заголовках указаны прямые адреса компаний. Если ссылки нет, сайт не подтверждён. '
             'Не утверждайте, что проверили доступность или получили ответ компании.', '',
             '## Указатель по одной услуге', '',
             'Сверяйте точную задачу с карточкой. Порядок в строке не означает рейтинг. '
             'В скобках указаны ограничения.', '']
    included = set()
    for key, label, results in data['byService']:
        listed = [ident + (' (частично)' if partial else '') for ident, partial in results]
        included.update(ident for ident, _ in results)
        if key == 'learning' and 'm12' in cards:
            listed.append('m12 (учебные платформы и медицинский тренажёр)')
        if key == 'mobile' and 'm9' in cards:
            listed.append('m9 (только в составе сервиса для зарядных станций)')
        index.append(f"- {key} · {label} — {', '.join(listed) or 'нет подтверждённых вариантов'}")
    assert included == set(cards), 'Check directory coverage before packaging'
    for key, c in cards.items():
        title = f"[{c['name']}]({c['url']})" if c['url'] else c['name'] + ' · сайт не подтверждён'
        index.extend(['', f"## {key} · {title}", '',
                      c['task'], '', 'Компетенции — ' + ', '.join(c['skills']) + '.',
                      '', 'Отрасли — ' + ', '.join(c['industries']) + '.',
                      '', '> ' + c['note']])
        for service in data['services']:
            if service['companyId'] != key:
                continue
            kind = 'Опубликованный пример' if service['verification']=='published_case' else 'Предложение'
            index.extend(['', f"### {service['serviceId']} · {service['name']}", '',
                          f"[{kind}]({service['url']}). {service['summary']}"])
            if service['aiStatus'] != 'explicit':
                index.append('Применение ИИ в этой услуге не подтверждено.')
            index.extend(service['limitations'])
    reference = SKILLS / 'acrkk-match' / 'references' / 'catalog.md'
    reference.parent.mkdir(parents=True, exist_ok=True)
    reference.write_text('\n'.join(index) + '\n', encoding='utf-8', newline='\n')
    return day, len(cards), len(data['byService'])


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    day, count, services = catalog()
    files = []
    for number, name in enumerate(NAMES, 1):
        skill = SKILLS / name
        assert read(skill / 'SKILL.md').startswith(f'---\nname: {name}\ndescription: ')
        contents = [skill / 'SKILL.md']
        if name == 'service-routing':
            contents.append(skill / 'references' / 'semantic-dictionary.json')
        if name == 'acrkk-match':
            contents.append(skill / 'references' / 'catalog.md')
        archive = OUT / f'{number:02d}-{name}.zip'
        with ZipFile(archive, 'w', compression=ZIP_DEFLATED) as z:
            for path in contents:
                z.writestr(path.relative_to(SKILLS).as_posix(), read(path).encode('utf-8'))
        with ZipFile(archive) as z:
            assert z.testzip() is None
            assert z.namelist().count(name + '/SKILL.md') == 1
            assert all(p.startswith(name + '/') for p in z.namelist())
        files.append(archive)

    ui = read(HERE / 'instruction.txt')
    api = read(ROOT / 'agent-instructions.md')
    page = read(HERE / 'setup.template.html')
    for key, value in {'UI': ui, 'API': api, 'DATE': day, 'COUNT': str(count),
                       'TOPICS': str(services)}.items():
        page = page.replace('{{' + key + '}}', escape(value, quote=False))
    for path in files:
        assert path.name in page and path.stem[3:] in ui
    prompt = OUT / 'instruction.txt'
    prompt.write_text(ui, encoding='utf-8', newline='\n')
    files.append(prompt)
    # Keep downloads functional when START.html is opened by itself or from file://.
    for path in files:
        mime = 'application/zip' if path.suffix == '.zip' else 'text/plain;charset=utf-8'
        data = b64encode(path.read_bytes()).decode('ascii')
        link = f'href="{path.name}" download'
        assert page.count(link) == 1
        page = page.replace(link, f'href="data:{mime};base64,{data}" download="{path.name}"')
    start = OUT / 'START.html'
    start.write_text(page, encoding='utf-8', newline='\n')
    files.append(start)

    # Explicit allowlist prevents accidental inclusion of workspace files or secrets.
    bundle = OUT.parent / 'Kod-vnedreniya-AI-Studio.zip'
    with ZipFile(bundle, 'w', compression=ZIP_DEFLATED) as z:
        for path in files:
            z.write(path, 'AI-Studio/' + path.name)
    print(f'{count} profiles, {services} topics, {len(NAMES)} skills. {bundle}')


if __name__ == '__main__':
    main()
