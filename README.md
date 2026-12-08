# Cerchi in pista

I circuiti di Formula 1 disegnati da cerchi che girano, ognuno attaccato al bordo
del precedente (epicicli, cioè serie di Fourier). Si sceglie un circuito e quanti
cerchi usare, e si vede subito dove il disegno esce di pista. Oppure si disegna un
circuito a mano, o unendo i puntini, e si scopre quanti cerchi servono.

![Anteprima](anteprima.png)

*Formula 1 circuits drawn by rotating circles (Fourier epicycles), with live error
measurements, a comparison with connect-the-dots, and a freehand drawing mode. The
interface is in Italian.*

## Che cosa si vede

- **La pista** in grigio, alla sua larghezza vera di 12 m quando lo zoom lo permette.
- **I cerchi**, dal più grande al più piccolo; la penna arancio è la punta dell'ultimo.
- **La curva** disegnata in questo giro: blu dove resta a meno di 6 m dalla linea
  centrale (dentro una pista larga 12 m), rossa dove esce.
- **I puntini** (facoltativi): altrettanti puntini, *smart points* (scelti uno alla
  volta tra i vertici, dove il disegno è più lontano dalla pista) o *equispaziati*,
  uniti da segmenti come nel gioco oppure da una spline: *cubica* (C², periodica,
  parametrizzata con la lunghezza delle corde) o di *Catmull-Rom* centripeta (C¹, senza
  riccioli).

## La fisica del giro

La curva dei cerchi è liscia: le derivate *z*′ e *z*″ si ottengono moltiplicando ogni
c<sub>k</sub> per 2π*ik* (FFT inversa). Ne vengono, in ogni punto, la curvatura
κ = Im(z̄′z″)/|z′|³ e la velocità massima in curva √(a<sub>lat</sub>/|κ|). Con una passata
in avanti (spinta massima) e una all'indietro (frenata massima) si ottiene il giro ideale
di un punto materiale, lo stesso dell'Esperimento 4 dell'articolo: con i valori di partenza
(4 g laterali, 4,5 g in frenata, 1,2 g di spinta, 350 km/h) Monza con 128 cerchi fa
1:15,639, esattamente come in Python.

Tutto selezionabile nel pannello *Fisica del giro*:
- **monoposto sul percorso**: una monoposto stilizzata che gira alla velocità del modello
  (un giro dura quanto un giro della penna, così si vede dove rallenta), con la velocità
  accanto;
- **colora la curva** per velocità, curvatura (raggio di curva) o accelerazione lungo la
  pista (frenata rossa, spinta verde), con la legenda in basso a destra;
- **telemetria**: velocità, curvatura con segno (sinistra positiva) o accelerazioni
  (longitudinale e laterale) lungo il giro, con il punto attuale, cronometro e letture;
- **parametri della monoposto**: accelerazione laterale, frenata, spinta e velocità
  massime; il tempo sul giro si ricalcola subito.

Niente aerodinamica, gomme o pilota: è un punto materiale. Il tempo dipende dal numero di
cerchi: con pochi le curve vengono troppo larghe, con tanti la curvatura sente gli spigoli
dei vertici dei dati e ondeggia anche sui rettilinei.

## Le misure

- **Distanza massima dalla pista**: distanza di Hausdorff tra la pista (campionata ogni
  metro) e la curva con *N* cerchi (8192 punti). Sotto i 6 m il disegno è *in pista*.
- **Errore quadratico**: per l'identità di Parseval, la radice della somma dei
  |c<sub>k</sub>|² esclusi, divisa per quella di tutti (il centro escluso).
- **Cerchi per restare in pista** e **per la forma** (errore quadratico 1%), **smart
  points per restare in pista**: il più piccolo numero che basta, provandoli tutti in
  ordine. Per i 40 circuiti sono gli stessi numeri dell'articolo (calcolati in Python e
  controllati in JavaScript); con le spline e per i disegni si calcolano nel browser.
  Con la spline cubica capita che non bastino nemmeno tutti i vertici: il sito scrive
  *mai*.
- **Il grafico**: la distanza dalla pista al crescere di cerchi e puntini.

Con *N* cerchi si tengono gli *N* coefficienti più grandi (oppure, a scelta, le
frequenze in ordine ±1, ±2, …). I coefficienti vengono da una FFT su 4096 punti
equidistanti lungo la pista: è la parametrizzazione di una macchina a velocità
costante. Un disegno a mano viene riscalato alla lunghezza scelta (3,3, 5 o 7 km).

Nella scheda *Disegna il tuo*, in modalità *Unisci i puntini*, anche i tuoi puntini si
possono unire con una spline: la curva che ne esce diventa la pista.

La pista di riferimento dei circuiti è la spezzata dei dati, con i suoi spigoli: una
spline che li arrotonda viene contata come errore anche dove forse è più vicina alla pista
vera.

Si può aprire direttamente un circuito: `index.html?circuito=mc-1929` (o
`?circuito=Monaco`).

## File

```
index.html        la pagina
style.css         lo stile
js/circuiti.js    i 40 tracciati in metri e le misure dell'articolo
                  (generato da ../codice/esporta_sito.py)
js/fourier.js     curve, FFT, epicicli, Hausdorff, puntini, spline chiuse,
                  derivate e fisica del giro
                  (funziona anche in Node: require("./js/fourier.js"))
js/app.js         l'interfaccia
anteprima.png     l'immagine qui sopra
```

Nessuna dipendenza e nessun server: basta aprire `index.html`, oppure pubblicare la
cartella con GitHub Pages. I caratteri (Barlow) vengono da Google Fonts; senza rete si
usano quelli di sistema.

## Dati

Tracciati da [bacinger/f1-circuits](https://github.com/bacinger/f1-circuits) di
Tomislav Bacinger, licenza MIT: spezzate di 80-202 vertici in longitudine e latitudine,
proiettate in metri con una proiezione equirettangolare locale e arrotondate al
decimetro. Formula 1 è un marchio dei rispettivi proprietari; questo sito non ha
legami con loro.

Fa parte della casella 8 del calendario dell'Avvento 2026, *Dall'unire i puntini
all'unire i cerchi: F1*.
