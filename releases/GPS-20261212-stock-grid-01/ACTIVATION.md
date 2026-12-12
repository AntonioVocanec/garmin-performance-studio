# Kompaktne kartice namirnica u Zalihama

Izdanje **GPS-20261212-stock-grid-01** aktivirano je 12. prosinca 2026. u 09:59 po zagrebačkom vremenu, iz revizije `387a3dd`. Prethodno izdanje bilo je [GPS-20261212-daily-load-01](../GPS-20261212-daily-load-01/ACTIVATION.md).

[Mobitel](mobile.png) · [Dodaci i namirnice zajedno](comparison.png) · [Računalo](desktop.png) · [Rezultati provjera](verification.json) · [Manifest](release-manifest.json)

## Raspored

Namirnice i dodaci dijele širinu stupaca, razmake, tipografiju i oblikovanje kartica. Dvije kartice stanu jedna uz drugu i na 320 px. Kod dodataka je zadržana ranija granica od pet vidljivih proizvoda, pri čemu peti proizvod na duljem popisu zauzima cijeli red. Kod namirnica peti i šesti ostaju u paru. Dulji popis namirnica mjeri prva tri retka i ograničava njihovu ukupnu visinu na 65 % visine zaslona. Ostatak se može pregledati pomicanjem popisa.

Na kartici ostaju naziv, mjesto pohrane, fizička količina i datum. Ako se raspoloživa količina razlikuje, prikazuje se zasebno. Nula i nepoznata vrijednost ostaju različite. Naziv zauzima do dva retka. Puni naziv, datum i raspoloživost dostupni su pod „Detalji i radnje”, gdje se u dijalogu može evidentirati otpad, premještaj ili korekcija. Svaki pojedini primitak zadržava svoj identifikator i verziju. Na uskim zaslonima uz povećan tekst datum i gumb za osvježavanje mogu se prelomiti u zasebne retke.

| Širina zaslona | Prva namirnica prije | Prva namirnica poslije | Prvi dodatak poslije |
|---|---:|---:|---:|
| 390 px | 332 × 273 px | 163 × 148 px | 163 × 168 px |
| 1366 px | 629 × 277 px | 631 × 159 px | 631 × 160 px |

Dimenzije su zaokružene na najbliži CSS piksel. Usporedba koristi iste sintetičke stavke. Visina pojedinog retka prilagođava se sadržaju.

## Provjera i aktivacija

- Dvije izgradnje u izdvojenoj radnoj kopiji proizvele su 116 istovjetnih datoteka. Provjera Sveltea prošla je bez pogrešaka i upozorenja. Vite i dalje prijavljuje veličinu paketa ECharts.
- Prošlo je 63 ciljanih scenarija u Chromiumu, 16 u Firefoxu i 7 u WebKitu. Test fotografija čeka da se obradi svaka odabrana slika. Testovi koji upisuju dva rasporeda dodataka za isti obrok pokrenuti su u odvojenim probnim bazama nakon što su u zajedničkoj bazi pronašli dva gumba istog imena.
- Dodatno su provjereni dodiri u simuliranim profilima Pixel 7 i iPhone 13 na 320, 360, 390 i 430 px uz 100 % i 125 % veličine teksta. Provjerene su fotografije, dugi nazivi, povrat fokusa, greška 422, odvojene zalihe istog imena, decimalni unos, korekcija na nulu i uklanjanje posljednje stavke. Fizički uređaj, cijela Playwright skupina i Python testovi nisu pokrenuti za ovu izmjenu sučelja.
- Prije aktivacije potvrđeno je svih 112 prethodnih datoteka. Dodane su 33 nove datoteke s oznakom sadržaja i atomski zamijenjen početni HTML. Raniji resursi ostali su dostupni. Poslužitelj nije ponovno pokretan. Baza i shema nisu mijenjane.
- Lokalna adresa i Tailscale vratili su uredan status te svih 116 datoteka s očekivanim SHA-256 vrijednostima. Na obje adrese Chromium je s produkcijskim sučeljem i simuliranim podatkovnim zahtjevima ponovio mjerenja na 14 širina od 320 do 1920 px. Položaji i veličine kartica odgovarali su testiranom izdanju, bez vodoravnog prelijevanja i pogrešaka preglednika. Snimke prikazuju isključivo probne podatke.

## Povratak s ovog izdanja

Dok je ovo aktivno izdanje, iz lokalne mape `backups/GPS-20261212-stock-grid-01` može se pokrenuti `py -3.14 -X utf8 deploy.py rollback`. Skripta provjerava identitet aktivnog HTML-a, vraća spremljeni HTML i provjerava prethodni manifest na obje adrese. Povratak sučelja ne dira Git povijest ni bazu. Zakrpa izvora i oba statička paketa čuvaju se u istoj mapi.
