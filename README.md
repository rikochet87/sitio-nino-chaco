# El Niño y el río · Chaco

Sitio web interactivo en 3D sobre el río Paraná, las inundaciones del Gran
Resistencia y su relación con El Niño, con datos de organismos oficiales.

## Qué muestra

- **Riesgo**: simulación de inundación por crecida del Paraná. Con el río a una
  altura dada en Barranqueras (o un escenario de recurrencia de la APA: 2, 10,
  50 y 100 años), el agua sale del cauce y ocupa el terreno conectado más bajo
  que ese nivel; la defensa del Gran Resistencia es un muro, y se pueden abrir
  brechas tocándola. Muestra profundidad, riesgo por hectárea (profundidad más
  personas del GHSL 2025), personas y escuelas alcanzadas, y se compara contra
  las manchas que vio el satélite.

- **El Niño**: el pico anual del Paraná en Barranqueras desde 1906, coloreado por
  la fase de El Niño (ONI de la NOAA) en los nueve meses previos. Al elegir un
  año, el mapa muestra el agua que vieron los satélites ese año.
- **La ciudad en 3D**: un deslizador de altura del río que pinta el terreno que
  queda debajo de ese nivel, según el plano de cotas de la APA, separando lo que
  protege la defensa. Se puede sumar dónde se vio agua con el río a esa altura
  (Landsat 1984–2023) y la ciudad construida en 1984 y hoy.
- **Río o lluvia**: las dos inundaciones del Gran Resistencia, junio de 1983 y
  enero de 2019, que caen en lugares distintos.
- **Hoy**: el Niño 2026-27 y el último dato del río.

Es observación y cuentas de cotas, **no una zonificación de riesgo**; la oficial
es de la APA.

## Datos

Salen del proyecto [sig-vial-chaco](https://github.com/rikochet87/sig-vial-chaco)
y se copian a `public/datos` con:

```bash
npm run datos -- ../sig-vial-chaco
```

| Dato | Fuente |
|---|---|
| Altura diaria del Paraná en Barranqueras, 1906–2026 | INA, Alerta Hidrológico |
| ONI, 1950–2026 | NOAA CPC (`datos-fuente/oni-cpc.csv`, copiado de oni.ascii.txt) |
| Manchas de agua 1982–2026 | Landsat y Sentinel-2, procesadas en sig-vial-chaco |
| Cotas del Gran Resistencia, grilla de 25 m, cero IGN | APA |
| Defensa y terraplenes | sig-vial-chaco |
| Relieve 3D | Mapzen Terrain Tiles (AWS), sin clave |
| Imagen de fondo | Esri World Imagery |

El relieve (mosaicos terrarium de la zona, z8 a z12) y la imagen Sentinel-2 de
fondo van con el sitio, para que ande sin pedir nada a otros servidores:

```bash
npm run autonomo -- ../sig-vial-chaco
# y la imagen a JPEG, por ejemplo con Python/Pillow:
# Image.open('.../s2_color_2023-11-12.png').convert('RGB').save('public/datos/imagen-2023-11-12.jpg', quality=82)
```

La grilla de cotas de la APA se guarda como PNG (rojo, byte alto; verde, byte
bajo) porque hay hostings que no sirven `.gz`.

La simulación usa una grilla de 30 m que arma `scripts/preparar_simulacion.py`
(numpy y Pillow): cotas de la APA donde existen y SRTM corrido −1,5 m en el resto,
calibrado contra seis manchas observadas (intersección sobre unión media 0,44).

```bash
python3 scripts/preparar_simulacion.py ../sig-vial-chaco
```

Limitaciones: no modela tiempo, caudal, lluvia ni desagües; el SRTM mide la
superficie con árboles y techos, y viene en metros enteros. Lo que sigue es un
modelo hidrodinámico 2D (HEC-RAS 2D o LISFLOOD-FP) con el MDE de 5 m del IGN.

Para actualizar el ONI, reemplazar `datos-fuente/oni-cpc.csv` con la columna
ANOM de oni.ascii.txt en centésimas, separada por comas, desde DJF 1950.

## Desarrollo

```bash
npm install
npm run dev      # http://localhost:5173
npm run build    # tsc + build en dist/
```

Publicado como página de Claude (privada hasta que se comparta). Para otro hosting: `BASE=./ npm run build` y subir `dist/`.

Stack: Vite, TypeScript y MapLibre GL JS. Es un sitio estático: se publica en
Vercel, Netlify o GitHub Pages (con `BASE=/sitio-nino-chaco/ npm run build`).
