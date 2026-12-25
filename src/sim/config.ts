/**
 * Wszystkie parametry fizyki i toru. Panel strojenia zmienia je na żywo,
 * symulacja dostaje obiekt jako argument (nie importuje globalnej instancji).
 */
import type { Venue } from './tracks';

export function defaultConfig() {
  return {
    track: {
      venue: 'classic' as Venue,
      straightLength: 80, // m
      radius: 38.2, // m, promień linii pomiarowej (1 m od krawężnika) → 400 m (FIM: 260–425)
      straightWidth: 14,
      bendWidth: 20,
    },
    start: {
      ready: 2, // s, „przygotuj się”
      minWait: 1, // s od sygnału do taśmy, losowane z ziarna
      maxWait: 3.5,
    },
    race: { laps: 4, timeLimit: 150 }, // po limicie (s) bieg się kończy
    collision: {
      radius: 0.42, // m, połowa szerokości motocykla z zawodnikiem
      halfLength: 0.6, // m, motocykl to odcinek tej długości (w każdą stronę) z zaokrągleniem
      restitution: 0.1,
      // siłę kontaktu mierzy prędkość zbliżania (m/s)
      wobbleSpeed: 2, // poniżej: otarcie bez skutków
      fallSpeed: 6.5, // powyżej: tylny zawodnik upada; pomiędzy: zachwianie
      wobbleKick: 0.25, // rad, o ile najmocniejsze zachwianie pogłębia uślizg
      wobbleSlow: 0.06, // jaką część prędkości zabiera najmocniejsze zachwianie
      wobbleTime: 0.6, // s, przez tyle nie da się zachwiać ponownie
    },
    ai: {
      level: 1, // 0 łatwy, 1 średni, 2 trudny
      horizon: 1.4, // s, na ile do przodu AI przewiduje
      // interval: co ile podejmuje decyzję; mistake: szansa przegapienia decyzji
      // grip: mnożnik przyczepności opon rywala (1 = taka sama jak gracza)
      levels: [
        { interval: 0.075, throttle: 0.95, wide: 0.5, reaction: 0.25, laneNoise: 0.8, safeSlipDeg: 42, mistake: 0.05, grip: 1 },
        { interval: 0.05, throttle: 1, wide: 0, reaction: 0.17, laneNoise: 0.3, safeSlipDeg: 45, mistake: 0, grip: 1 },
        { interval: 0.033, throttle: 1, wide: 0, reaction: 0.1, laneNoise: 0.2, safeSlipDeg: 48, mistake: 0, grip: 1.05 },
      ],
    },
    turn: {
      tap: 0.2, // jaką część siły skrętu ma pierwsza chwila naciśnięcia
      tapTime: 0.2, // po ilu sekundach trzymania skręt ma pełną siłę
      inRate: 4, // jak szybko skręt dochodzi do softDepth (1/s); im bliżej, tym wolniej
      reserve: 0.2, // zapas, dzięki któremu końcówka tego dochodzenia się nie wlecze
      softDepth: 0.7, // od tej głębokości skręt pogłębia się w tempie slowRate
      slowRate: 0.035, // tempo powyżej softDepth (1/s)
      outRate: 4, // jak szybko skręt wygasa po puszczeniu (1/s); im płytszy, tym wolniej
      outMin: 0.4, // najwolniejsze prostowanie (1/s), żeby doszedł do zera
      counterRate: 4.5, // jak szybko strzałka w przeciwną stronę go prostuje (1/s)
      maxRight: 0.5, // najgłębszy skręt w prawo
    },
    engine: {
      powerPerMass: 270, // W/kg (moc użyteczna / masa zestawu)
      maxAccel: 13, // m/s², ograniczenie przy małej prędkości
      lag: 0.12, // s, bezwładność gazu
    },
    tyre: {
      mu: 1.8, // przyczepność (z uwzględnieniem podparcia o odsypany materiał)
      peakSlipDeg: 60, // uślizg, przy którym boczna siła opony jest maksymalna
      scrub: 0.55, // jaka część siły bocznej hamuje motocykl
    },
    // dwa koła: obrót bierze się z różnicy sił przodu i tyłu względem środka ciężkości
    wheels: {
      frontArm: 0.77, // m od środka ciężkości do przedniego koła
      rearArm: 0.56, // m do tylnego
      height: 0.45, // m, wysokość środka ciężkości w złożeniu; gaz odciąża przód
      inertia: 0.15, // m², moment bezwładności obrotu / masa
      tiltRate: 4, // jak szybko motocykl kładzie się za drobną zmianą skrętu (1/s); mało, żeby stukanie nim nie bujało
      tiltBoost: 130, // o ile szybciej (1/s), gdy skręt mocno mu ucieka, czyli przy trzymaniu strzałki
      camber: 0.2, // część przyczepności, którą daje samo pochylenie, zanim zacznie się uślizg
      camberRight: 0.7, // to samo w prawo: tam motocykl skręca głównie pochyleniem
      drop: 0.8, // m, o ile w pełnym złożeniu środek ciężkości schodzi w bok od linii kół
      frontPeakDeg: 14, // kąt natarcia, przy którym przednie koło trzyma najmocniej
      hands: 18, // jak szybko zawodnik koryguje kierownicę (1/s)
    },
    handling: {
      maxSlipDeg: 62, // uślizg docelowy przy pełnym skręcie
      rightSlipDeg: 24, // w prawo motocykl głównie się kładzie, tył prawie nie ucieka
      slipResponse: 7, // jak szybko motocykl osiąga zadany uślizg (1/s)
      yawResponse: 10, // jak mocno zawodnik koryguje obrót kierownicą (1/s)
      lowSpeedYaw: 0.9, // prędkość obrotu przy bardzo małej prędkości (rad/s)
      lowSpeed: 5, // m/s
    },
    drag: {
      air: 0.0072, // 1/m
      rolling: 0.4, // m/s²
      infield: 7, // dodatkowe hamowanie za krawężnikiem (m/s²)
    },
    fall: {
      slipDeg: 50,
      slipTime: 0.2, // s ponad progiem, zanim nastąpi upadek
      leanDeg: 66,
      fenceSpeed: 8, // m/s prostopadle do bandy
      grassDepth: 1.5, // m za krawężnikiem, dalej przy prędkości jest upadek
      grassSpeed: 8, // m/s
      slideDecel: 9,
    },
    fence: {
      radius: 0.5,
      // siłę kontaktu mierzy prędkość prostopadła do bandy (m/s); upadek: fall.fenceSpeed
      touchSpeed: 1.8, // poniżej: dotknięcie i tarcie, powyżej: uderzenie
      friction: 0.1, // tarcie: jaka część prędkości prostopadłej ubywa z prędkości wzdłuż bandy
      gasOff: 0.2, // s, na tyle zawodnik zamyka gaz, gdy dotknie bandy
      scrapeDecel: 3, // m/s², tarcie przy jeździe po bandzie
      hitSlow: 0.3, // jaką część prędkości zabiera najmocniejsze uderzenie
      restitution: 0.15, // odbicie od bandy po uderzeniu
    },
    rules: {
      lineWidth: 0.25, // m, biała linia; za nią obiema kołami = wykluczenie
      wheelBase: 0.7, // m od środka do punktu styku każdego koła
      pushedExcuse: 1, // s po kontakcie, w których wyjazd jest usprawiedliwiony
      avoidRadius: 6, // m od leżącego, w których wolno go ominąć po murawie
    },
  };
}

export type Config = ReturnType<typeof defaultConfig>;
