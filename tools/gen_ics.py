# Gera shape.ics — agenda assinável no iPhone (Calendário > Adicionar Assinatura).
# Novo ciclo a partir de CYCLE_START (= cycleStartDate em data.js). A letra do treino NÃO entra
# no calendário: no app ela segue o último treino concluído (faltas não pulam a sequência).
# Treinos seg/ter/qua/sex/sáb 19h; descanso ativo qui (Abdômen 1) e dom (Abdômen 2); check-in dom 08:30.
from datetime import date, timedelta
import os

CYCLE_START = date(2026, 12, 21)
TRAIN_WD = {0, 1, 2, 4, 5}          # Python: 0=seg ... 6=dom
ABS = {3: 'Abdômen 1', 6: 'Abdômen 2'}
END = CYCLE_START + timedelta(days=7 * 26)

def is_train(d):
    return d.weekday() in TRAIN_WD

def fmt(d, h, m):
    return f"{d.strftime('%Y%m%d')}T{h:02d}{m:02d}00"

events = []

def add(uid, dtstart, dtend, summary, desc='', allday=False, alarm_min=None):
    ev = ['BEGIN:VEVENT', f'UID:{uid}@gusta-monteiro.github.io', f'DTSTAMP:20260812T120000Z']
    if allday:
        ev += [f'DTSTART;VALUE=DATE:{dtstart}', f'DTEND;VALUE=DATE:{dtend}']
    else:
        ev += [f'DTSTART;TZID=America/Sao_Paulo:{dtstart}', f'DTEND;TZID=America/Sao_Paulo:{dtend}']
    ev.append(f'SUMMARY:{summary}')
    if desc:
        ev.append(f'DESCRIPTION:{desc}')
    if alarm_min:
        ev += ['BEGIN:VALARM', 'ACTION:DISPLAY', f'TRIGGER:-PT{alarm_min}M', f'DESCRIPTION:{summary}', 'END:VALARM']
    ev.append('END:VEVENT')
    events.append('\r\n'.join(ev))

d = CYCLE_START
while d <= END:
    week = (d - CYCLE_START).days // 7 + 1
    tmin, rmin = (15, 30) if week <= 2 else (25, 40)
    if is_train(d):
        add(f'shape-treino-{d.isoformat()}', fmt(d, 19, 0), fmt(d, 20, 30),
            'Treino 19h (ver letra no app)',
            f'Musculação + {tmin} min de cardio. Descanso 90–180s. https://gusta-monteiro.github.io/shape/',
            alarm_min=30)
    else:
        add(f'shape-descanso-{d.isoformat()}', fmt(d, 19, 0), fmt(d, 20, 0),
            f'Descanso ativo — Cardio + {ABS[d.weekday()]}',
            f'{rmin} min de cardio + {ABS[d.weekday()]} (descansos 30–45s). Antebraço opcional.',
            alarm_min=30)
        if d.weekday() == 6:  # domingo: check-in de manhã
            add(f'shape-checkin-{d.isoformat()}', fmt(d, 8, 30), fmt(d, 8, 45),
                'Check-in — Peso em jejum + Fotos',
                'Pesar em jejum, fotos frente/lado/costas. Registrar no app.',
                alarm_min=None)
    d += timedelta(days=1)

add('shape-ciclo-2026-12-21', CYCLE_START.strftime('%Y%m%d'),
    (CYCLE_START + timedelta(days=1)).strftime('%Y%m%d'), 'Início do novo ciclo (Treino A)', allday=True)

cal = '\r\n'.join([
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//shape//treino-dieta//PT',
    'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', 'X-WR-CALNAME:Shape — Treino & Dieta',
    'X-WR-TIMEZONE:America/Sao_Paulo',
    'BEGIN:VTIMEZONE', 'TZID:America/Sao_Paulo', 'BEGIN:STANDARD',
    'DTSTART:19700101T000000', 'TZOFFSETFROM:-0300', 'TZOFFSETTO:-0300',
    'TZNAME:-03', 'END:STANDARD', 'END:VTIMEZONE',
    *events, 'END:VCALENDAR', ''])

out = os.path.join(os.path.dirname(__file__), '..', 'shape.ics')
with open(out, 'w', encoding='utf-8', newline='') as f:
    f.write(cal)
print('shape.ics:', cal.count('BEGIN:VEVENT'), 'eventos')
