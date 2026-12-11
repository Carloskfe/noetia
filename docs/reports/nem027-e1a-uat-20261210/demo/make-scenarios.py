#!/usr/bin/env python3
"""The acceptance tests, written once. Produces scenarios.json (the form in the browser) and ../uat-checklist.md (to read or print)."""
import json, os
HERE = os.path.dirname(os.path.abspath(__file__))
G = []


def group(name, intro): G.append({'name': name, 'intro': intro, 'tests': []})
def test(id, title, book, steps, expect, known=None): G[-1]['tests'].append({'id': id, 'title': title, 'book': book, 'steps': steps, 'expect': expect, 'known': known})


HEAD = 'Press the round blue headphones button.'
START = 'Choose “Desde el principio / From the beginning”.'
CLOSE = 'Press the ✕ of the audio panel (back to reading).'
FWD, BACK = '“Avanzar dos frases / Forward two phrases” (the right arrow)', '“Retroceder dos frases / Back two phrases” (the left arrow)'

group('1. Reading', 'Each phrase starts with the number the app uses for it. Titles and breaks use up numbers too, so some numbers are missing.')
test('R-1', 'Open a text-only book', 'uat-a', ['Open book A.'],
     ['The text appears in pages.', 'There is no headphones button.'])
test('R-2', 'Pages and scrolling', 'uat-a', ['Turn a few pages with the arrow keys, or by clicking the page edges.', 'Switch to scrolling with the layout button in the top bar, and scroll.', 'Switch back to pages.'],
     ['Pages turn one at a time, with no cut-off lines.', 'Scrolling is smooth.'])
test('R-3', 'Close and reopen', 'uat-b', ['Open book B, without starting the audio. Turn to the last page. Wait 3 seconds.', 'Note the first phrase number. Look at “Saved reading positions” on this page.', 'Close the book’s tab and open book B again.'],
     ['The saved position is the first phrase of that page.', 'The book opens on the page with that phrase.', 'A note says “No podemos confirmar que aquí te quedaste exactamente / We can’t confirm that this is exactly where you left off”. This caution is intended for now.'])
test('R-4', 'Automatic movement is not reading', 'uat-a', ['Right after R-3, look at the number of saves for book B.', 'Open the book again, touch nothing for 10 seconds, and look again.'],
     ['The number of saves did not change.'])
test('R-5', 'The position belongs to one person', 'uat-a', ['After R-3, choose “Person 2” on this page and open book B.', 'Afterwards choose “Person 1” again and open it once more.'],
     ['Person 2 starts at the beginning. Person 1 still has their place.'])
test('R-6', 'Close and reopen a text-only book', 'uat-a', ['Open book A, turn to page 5 and wait 3 seconds.', 'Close the tab and open book A again.'],
     ['The book opens on page 5.'],
     )
test('R-7', 'A book that is only a text file', 'uat-t', ['Open book T and scroll down.', 'Close the tab and open it again.'],
     ['The text can be read.', 'It opens at the beginning, and no position is saved for it.'],
     'Known limit: a plain text file has no phrases, so there is no place that could be saved safely. This belongs to how books are imported.')

group('2. Active Listening (text and audio together)', 'The voice is a computer voice and says each phrase number aloud, so you can hear whether the highlight is right.')
test('H-1', 'Start from the beginning', 'uat-b', ['Open book B.', HEAD, START],
     ['The voice starts at phrase 2.', 'The highlighted number is the number you hear.'])
test('H-2', 'Choose a narrated phrase', 'uat-b', ['Pause. Click phrase 8. Press play.', 'While it plays, click phrase 4 and choose “Mover aquí / Move here”.'],
     ['It plays from phrase 8.', 'While playing it first asks. Then it plays from phrase 4.'])
test('H-3', 'Choose a phrase without audio', 'uat-d', ['Open book D. ' + HEAD + ' ' + START, 'Pause. Click phrase 8.', 'Then click phrase 1.'],
     ['Phrase 8 is not in the audio: the highlight goes to phrase 6, the last narrated one before it.', 'Phrase 1 has nothing narrated before it: nothing happens.'])
test('H-4', 'Choose a chapter title', 'uat-b', ['Open book B, start listening, pause.', 'Click the title “Capítulo dos. La cueva”.'],
     ['The highlight goes to phrase 14, the first of that chapter.'])
test('H-5', 'Two phrases forward and back', 'uat-b', ['Paused, click phrase 4.', f'Press {FWD} once.', f'Press {BACK} once.'],
     ['4 → 6 → 4.'])
test('H-6', 'Across a chapter', 'uat-b', ['Paused, click phrase 11.', f'Press {FWD} once.', f'Press {BACK} once.'],
     ['11 → 15 → 11. Phrases 12 and 13 are the break and the title.'])
test('H-7', 'Press quickly', 'uat-b', ['Paused, click phrase 2.', f'Press {FWD} three times, quickly.'],
     ['It ends on phrase 8. No press is lost.'])
test('H-8', 'Pause and resume', 'uat-b', ['Play, pause in the middle of a phrase, wait 5 seconds, play.'],
     ['It goes on from the same word. Nothing is repeated or skipped.'])
test('H-9', 'Five speeds', 'uat-b', ['While it plays, press 0.75×, 1×, 1.25×, 1.5× and 2×.'],
     ['The voice changes speed each time, without jumping.', 'The highlight stays with the voice.', 'The chosen speed is marked.'])
test('H-10', 'End of the book', 'uat-b', ['Drag the time bar close to the end, and let it play to the end.', 'Press play again.'],
     ['It stops at the end by itself. It does not start again alone.', 'Pressing play starts from the beginning.'])

group('3. Audio only', '')
test('A-1', 'A book that is only audio', 'uat-c', ['Open book C. ' + HEAD + ' ' + START],
     ['The book says that it has no text.', 'A notice says that this book has no synchronization yet, and that phrases will not be highlighted.', 'The audio plays.'])
test('A-2', 'Ten seconds', 'uat-c', ['Use the two arrows beside play. They say “10s”.', 'Drag the time bar.'],
     ['The audio moves 10 seconds each time, or to the chosen time.'])
test('A-3', 'Speed', 'uat-c', ['Change the speed twice.'], ['The voice changes speed without jumping.'])
test('A-4', 'Listening only does not move the reading place', 'uat-b', ['Open book B and start listening. After about 15 seconds choose “Solo audio — ocultar texto / Audio only — hide text”.', 'Wait 3 seconds. Note the saved position of book B and its number of saves, on this page.', 'Listen for 20 seconds more and look again.'],
     ['The text disappears and the audio goes on without a pause.', 'The saved position and the number of saves stay the same.'])

group('4. Changing between modes', '')
test('M-1', 'Active Listening → reading', 'uat-b', ['Start listening. After a few phrases press ✕ in the panel. Wait 10 seconds.'],
     ['The audio stops and stays silent.', 'The text stays, without a highlight.'])
test('M-2', 'Audio only → reading', 'uat-b', ['Start listening, choose “Solo audio / Audio only”.', 'Press the headphones button in the top bar.'],
     ['The audio stops. The text is back.'])
test('M-3', 'Reading → listening: where to start', 'uat-b', ['After M-1 or M-2, click a phrase further on (you are now reading there).', HEAD],
     ['Nothing plays yet. It asks “¿Dónde empezamos? / Where do we start?”.', 'It offers: continue listening at the time where the audio stopped, pick a phrase, continue from the phrase you clicked, or the beginning.'])
test('M-4', 'Each answer is respected', 'uat-b', ['Choose “Continuar escuchando / Continue listening”.', 'Go back to reading and press the headphones again. Choose another answer.'],
     ['It goes on exactly where the voice stopped, not at the beginning.', 'Each choice starts where it says.'])
test('M-5', 'Only one voice', 'uat-b', ['While it plays, change several times and quickly between Active Listening and Audio only.'],
     ['You never hear two voices. The audio does not restart.'])
test('M-6', 'Back to reading during a jump', 'uat-r3', ['Open book R3 and start from the beginning.', 'After phrase 3 click phrase 20, choose “Mover aquí / Move here”, and press ✕ in the panel at once.', 'Wait 5 seconds. ' + HEAD],
     ['It is silent, and phrase 20 is not saved.', '“Continuar escuchando / Continue listening” offers the time you really heard, about 10 seconds, not 1:01.'])

group('5. When something goes wrong', 'Books R1 to R4 have a connection that fails on purpose, always in the same place. Open the book again to repeat the fault.')
test('F-1', 'A short interruption', 'uat-r1', ['Open book R1, start from the beginning, and listen past phrase 6.'],
     ['Around 15 seconds the connection breaks. After at most a short silence the audio goes on by itself from the same place.', 'It does not go back to the beginning.'])
test('F-2', 'A jump that does not arrive', 'uat-r3', ['Open book R3 and start from the beginning.', 'After phrase 3 click phrase 20 and choose “Mover aquí / Move here”. Wait 15 seconds.'],
     ['The audio cannot get there. It returns by itself to where you were and goes on.', 'The saved position is never phrase 20.'])
test('F-3', 'The saved place cannot be reached', 'uat-r3', ['Open book R3 again. Click phrase 20 and wait 3 seconds: you are reading there.', HEAD + ' Choose “Continuar desde frase 20 / Continue from phrase 20”. Wait 10 seconds.'],
     ['It stays silent. It does not play from the beginning.', 'A notice says that the audio couldn’t get to that point, and what you can do.', 'Your saved position is still phrase 20.'])
test('F-4', 'A book whose synchronization is useless', 'uat-e', ['Open book E. ' + HEAD + ' ' + START, 'Choose “Solo audio / Audio only” and go on listening.', 'Look at “Saved reading positions”.'],
     ['A notice says that phrases will not be highlighted. No phrase is highlighted wrongly.', 'The audio plays, the steps are 10 seconds, and audio only works.', 'Listening saves no reading position for book E.'])
test('F-5', 'The audio does not come back', 'uat-r2', ['Open book R2, start from the beginning and listen past phrase 6.', 'When it stops, press play.'],
     ['It tries a few times and then stops, with the notice “La reproducción se detuvo… / Playback stopped…”.', 'It does not go on trying for ever. The text can still be read.', 'Pressing play tries again, and ends in the same notice.'])
test('F-6', 'Trying again', 'uat-r3', ['Right after F-3, wait another 25 seconds. Nothing should start by itself.', 'Press play.'],
     ['It plays from phrase 20, and the notice disappears.', 'If you press play too early, the same notice comes back. Press play again later.'])
test('F-7', 'Audio that is slow to load', 'uat-r4', ['Open book R4. ' + HEAD + ' ' + START + ' Wait 12 seconds.'],
     ['After some seconds of silence it starts by itself, from the beginning, with the right highlight.'])

group('6. Texts and labels', '')
test('U-1', 'Spanish and English', 'uat-b', ['Choose “English” on this page and open book B. Go through reading, Active Listening and Audio only.', 'Do the same in “Español”.'],
     ['Every label and message of the reader is in the chosen language.'])
test('U-2', 'Labels of the controls', 'uat-b', ['Rest the pointer on the buttons and read the panels.'],
     ['The names of the modes and of the controls are clear to you.', 'The step buttons say “2 frases / 2 phrases” with text, and “10s” without.'])
test('U-3', 'Buttons that cannot be used', 'uat-b', ['Paused, click phrase 2.', 'Turn to the last page with the right arrow key and click phrase 35.'],
     ['On phrase 2 the back arrow is grey. On phrase 35 the forward arrow is grey.'])
test('U-4', 'Messages', None, ['Think back to the messages of R-3, M-3, A-1, F-3, F-4 and F-5.'],
     ['You understood each one, and knew what to do next.'])

total = sum(len(g['tests']) for g in G)
json.dump({'groups': G}, open(os.path.join(HERE, 'scenarios.json'), 'w'), ensure_ascii=False, indent=1)
with open(os.path.join(HERE, '..', 'uat-checklist.md'), 'w') as f:
    f.write('# NEM-027 E-1A reader: user acceptance checklist\n\nGenerated by `demo/make-scenarios.py`. The same tests, with fields to fill in, are on <http://localhost:3900/demo> while the\n'
            f'demonstration runs. {total} tests, about 50 minutes. They can be done in any order and in several sittings.\n\nResult: **pass**, **fail** or **not applicable**.\n')
    for g in G:
        f.write(f"\n## {g['name']}\n\n" + (g['intro'] + '\n\n' if g['intro'] else '') + '| ID | Test | Book | What to do | What should happen |\n|---|---|---|---|---|\n')
        for t in g['tests']:
            f.write(f"| {t['id']} | {t['title']} | {(t['book'] or '–').replace('uat-', '').upper()} | {' <br>'.join(f'{i + 1}. {s}' for i, s in enumerate(t['steps']))} | {' <br>'.join(t['expect'])}{' <br>**' + t['known'] + '**' if t['known'] else ''} |\n")
print(total, 'tests')
