#!/usr/bin/env python3
"""NEM-027 E-1A-UAT: the synthetic test books. Original text, spoken by the espeak-ng library already on this computer.

Nothing comes from the catalogue, from production or from FA-1. Every start time is known because the audio is put
together phrase by phrase. These are ARTIFICIAL TIMING FIXTURES: they say nothing about the synchronization quality of
real audiobooks. Usage: make-books.py <output dir>      (needs python3, libespeak-ng.so.1 and ffmpeg; no network)
"""
import array, ctypes, json, os, subprocess, sys, wave

OUT = sys.argv[1]
os.makedirs(OUT, exist_ok=True)
lib = ctypes.CDLL('libespeak-ng.so.1')
RATE = lib.espeak_Initialize(2, 0, None, 0)  # 2 = synchronous, no sound device
heard = array.array('h')
CALLBACK = ctypes.CFUNCTYPE(ctypes.c_int, ctypes.POINTER(ctypes.c_short), ctypes.c_int, ctypes.c_void_p)


@CALLBACK
def collect(samples, count, _events):
    if samples and count > 0:
        heard.extend(samples[:count])
    return 0


lib.espeak_SetSynthCallback(collect)
if lib.espeak_SetVoiceByName(b'es-419') != 0:
    sys.exit('the Spanish voice is missing')
lib.espeak_SetParameter(1, 150, 0)  # words per minute


def speak(text):
    del heard[:]
    data = text.encode()
    lib.espeak_Synth(data, len(data) + 1, 0, 0, 0, 1, None, None)
    lib.espeak_Synchronize()
    loud = [i for i in range(0, len(heard), 64) if abs(heard[i]) > 200]
    return heard[max(0, loud[0] - 64):loud[-1] + 256] if loud else heard[:]


def silence(seconds):
    return array.array('h', bytes(2 * int(RATE * seconds)))


class Book:
    """The number at the start of each phrase is the number the app itself shows: "Continuar desde frase N"."""

    def __init__(self):
        self.phrases, self.audio = [], array.array('h')

    def add(self, text, kind='text', **more):
        i = len(self.phrases)
        shown = '' if kind == 'paragraph-break' else text if kind == 'heading' else f'{i + 1}. {text} '
        self.phrases.append({'index': i, 'text': shown, 'type': kind, 'startTime': 0, 'endTime': 0, **more})
        return self.phrases[-1]

    def say(self, text, gap=0.45):
        start = len(self.audio) / RATE
        self.audio.extend(speak(text))
        end = len(self.audio) / RATE
        self.audio.extend(silence(gap))
        return round(start, 3), round(end, 3)

    def narrated(self, text):
        p = self.add(text)
        p['startTime'], p['endTime'] = self.say(f"{p['index'] + 1}, {text}")
        return p

    def unmatched(self, text):
        return self.add(text, exception=True)

    def chapter(self, title):
        if self.phrases:
            self.add('', 'paragraph-break')
        self.add(title, 'heading')

    def seconds(self):
        return round(len(self.audio) / RATE, 2)

    def save(self, name, mp3):
        wav = os.path.join(OUT, name + '.wav')
        with wave.open(wav, 'wb') as w:
            w.setnchannels(1); w.setsampwidth(2); w.setframerate(RATE); w.writeframes(self.audio.tobytes())
        if not mp3:
            return name + '.wav'
        subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', wav, '-b:a', '64k', os.path.join(OUT, name + '.mp3')], check=True)
        os.remove(wav)
        return name + '.mp3'


FARO = [('Capítulo uno. La llegada', [
    'Marina llegó al faro una tarde de viento.', 'La puerta azul estaba abierta.', 'Dentro olía a sal y a madera vieja.',
    'Subió despacio la escalera de caracol.', 'Contó cada escalón en voz baja.', 'Arriba encontró una lámpara apagada.',
    'Sobre la mesa había un cuaderno sin nombre.', 'Alguien había dibujado un mapa en la primera página.',
    'El mapa señalaba una cueva junto al mar.', 'Marina cerró el cuaderno y miró el horizonte.']),
  ('Capítulo dos. La cueva', [
    'A la mañana siguiente el mar estaba en calma.', 'Marina bajó a la playa con una linterna.', 'Las gaviotas la siguieron un buen rato.',
    'Detrás de las rocas encontró la entrada.', 'El aire era frío y olía a lluvia.', 'En la pared brillaban pequeñas conchas.',
    'Una caja de metal descansaba sobre la arena.', 'Estaba cerrada con un nudo de marinero.', 'Marina sabía deshacer ese nudo.',
    'Su abuela se lo había enseñado de niña.']),
  ('Capítulo tres. La luz', [
    'Dentro de la caja había una llave y una carta.', 'La carta estaba escrita por su abuela.', 'Decía que el faro necesitaba compañía.',
    'Marina volvió corriendo a la torre.', 'La llave abrió una puerta pequeña.', 'Detrás dormía el viejo mecanismo.',
    'Giró la rueda con las dos manos.', 'La lámpara se encendió poco a poco.', 'Desde el mar respondió la sirena de un barco.',
    'Y el faro no volvió a quedarse solo.'])]


def faro(chapters):
    b = Book()
    for title, lines in chapters:
        b.chapter(title)
        for line in lines:
            b.narrated(line)
    return b


books = []


def publish(id, title, about, b=None, audio=None, **more):
    books.append({'id': id, 'title': title, 'about': about, 'phrases': b.phrases if b and b.phrases else None, 'audio': audio,
                  'seconds': b.seconds() if audio else None, **more})


# A. Text only. Long enough for several pages.
a = Book()
who = ['Marina', 'El cartero', 'La panadera', 'Un niño del puerto', 'El maestro', 'La vecina de enfrente', 'Un viajero']
does = ['abre la ventana y saluda a la calle', 'cuenta una historia que nadie había oído', 'guarda una carta para leerla más tarde',
        'mira pasar los barcos desde el muelle', 'camina sin prisa hasta la plaza', 'compra pan y vuelve por el camino largo',
        'se sienta a la sombra y lee un rato', 'pregunta la hora aunque lleva reloj', 'escucha la lluvia detrás del cristal',
        'recoge una concha y se la lleva al bolsillo', 'apunta una palabra nueva en su cuaderno']
when = ['Por la mañana', 'Al mediodía', 'Cuando cae la tarde', 'Antes de dormir', 'Los días de viento']
for c, title in enumerate(['Primera parte. El puerto', 'Segunda parte. La plaza', 'Tercera parte. El camino', 'Cuarta parte. La noche']):
    a.chapter(title)
    for i in range(45):
        n = c * 45 + i
        w = who[(n * 3 + c) % len(who)]
        a.add(f'{when[(n + c) % len(when)]}, {w[0].lower() + w[1:] if w != "Marina" else w} {does[(n * 5 + c) % len(does)]}.')
publish('uat-a', 'A · El pueblo (solo texto)', 'Text only. 4 parts, 180 phrases, no audio.', a)

# B. Synchronized, three chapters.
b = faro(FARO)
publish('uat-b', 'B · El faro (sincronizado)', 'Synchronized. 3 chapters, 30 narrated phrases.', b, b.save('b', True))

# C. Audio only.
c = Book()
c.say('Este libro solo tiene audio. No tiene texto ni sincronización.', 0.8)
for n in range(1, 31):
    c.say(f'Parte {n}. ' + FARO[(n - 1) // 10][1][(n - 1) % 10], 0.6)
publish('uat-c', 'C · El faro (solo audio)', 'Audio only, without text or synchronization map. 30 numbered parts.', c, c.save('c', True))

# D. Deliberately imperfect. The text of each phrase says what is wrong with it.
d = Book()
d.unmatched('Prólogo escrito. Esta frase no está en el audio y no tiene ninguna narrada antes.')
d.say('Bienvenidos. Esta presentación se oye, pero no está en el texto.', 1.0)
d.chapter('Capítulo uno. Frases sin audio')
d.narrated('Esta es la primera frase narrada.')
d.narrated('Esta es la segunda frase narrada.')
d.narrated('Esta es la tercera frase narrada.')
d.unmatched('Esta nota no está en el audio.')
d.unmatched('Esta segunda nota tampoco está en el audio.')
d.narrated('Aquí el audio vuelve a coincidir con el texto.')
p = d.add('Esta frase se oye, pero su tiempo está mal: termina antes de empezar.')
s, e = d.say(f"{p['index'] + 1}, Esta frase se oye, pero su tiempo está mal.")
p['startTime'], p['endTime'] = e, s
d.narrated('Después del tiempo equivocado todo sigue bien.')
d.chapter('Capítulo dos. Identidad equivocada')
d.narrated('Esta frase es normal.')
p = d.narrated('Esta frase tiene una identidad equivocada: se resalta, pero no se puede elegir ni guardar.')
p['index'] = str(p['index'])
d.narrated('Esta frase vuelve a ser normal.')
d.narrated('Esta es la última frase narrada.')
d.chapter('Apéndice')
d.unmatched('Esta nota final no está en el audio.')
publish('uat-d', 'D · Libro imperfecto', 'Synchronized with deliberate faults. Each phrase says what is wrong with it.', d, d.save('d', True))

# E. Text and audio, but no usable time at all.
e_ = faro(FARO[:1])
for p in e_.phrases:
    p['startTime'], p['endTime'] = p['endTime'], p['startTime']
publish('uat-e', 'E · Sincronización inservible', 'Text and audio, but every time in the synchronization map is wrong.', e_, e_.save('e', True))

# T. Only a text file: no phrases, so no identity and no reading place.
with open(os.path.join(OUT, 't.txt'), 'w') as f:
    f.write('\n\n'.join(f'Párrafo {i + 1}. ' + FARO[i // 10 % 3][1][i % 10] + ' ' + FARO[(i // 10 + 1) % 3][1][(i * 3) % 10] for i in range(90)))
publish('uat-t', 'T · Archivo de texto', 'Only a text file, without phrases. 90 paragraphs, no audio.', text='t.txt')

# R1..R4. The same story with a network that fails in one exact way. WAV: the byte says the second.
r = faro(FARO[:2])
wav = r.save('r', False)
for id, title, about, fault in [
    ('uat-r1', 'R1 · Corte breve', 'The audio connection breaks once at 15 s. A new address works.', {'kind': 'cut-once', 'at': 15}),
    ('uat-r2', 'R2 · Corte definitivo', 'The audio connection breaks at 15 s and never comes back.', {'kind': 'cut-always', 'at': 15}),
    ('uat-r3', 'R3 · Saltos que no llegan', 'Jumping beyond 40 s: the data arrives 25 s late.', {'kind': 'late', 'at': 40, 'delay': 25}),
    ('uat-r4', 'R4 · Audio lento', 'The audio needs 8 s before it begins to arrive.', {'kind': 'late', 'at': 0, 'delay': 8})]:
    publish(id, title, about, r, wav, fault=fault)

with open(os.path.join(OUT, 'books.json'), 'w') as f:
    json.dump(books, f, ensure_ascii=False, indent=1)
for x in books:
    print(x['id'], x['title'], len(x['phrases'] or []), 'phrases', x['seconds'], 's', x['audio'])
