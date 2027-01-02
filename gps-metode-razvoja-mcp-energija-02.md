# OTKOR – MCP i Energija
2027-01-02

## Odluke

Uredne obrade razlikuju provjereni stariji datum mjerenja od neuspjeha dohvata.

## Izmjene

### OTKOR · MCP i Energija (2. 1. 2027.)

- Ocjenu uspona u mcp_hill_refresh i hill_dated_archive mijenjati samo potpunom revizijom istog izvora uz provjeru stanja prije poziva. U mcp_activity_refresh usporediti jedan neprekinuti napor sa sažetkom, a u mcp_activity_details provjeriti svaku sekundu sobne vožnje kod ponovljenog vremena početka.
- U mcp_profile_companion_contract i mcp_profile_extra zadržati izvorni datum, a oznaku odgovora FIT-a provjeriti nakon čitanja, uz istu sesiju i račun. EnergySummary odvaja mirovanje i aktivnost od prilagodbe cilja. U WebKitu provjeriti pritisak i otpuštanje na istom gumbu grafa aktivnosti i Hill Scorea.

## Provjere

- GPS-20270102-mcp-energy-01 objavljen i provjeren. Prošlo je 1.105 testova i 330 scenarija. U redovnom ciklusu sva tri posla uspješna, bez odgoda. Datum starijeg mjerenja ostaje vidljiv.

## Otvoreno

- Mjerenje može ostati na zadnjem potvrđenom datumu dok izvor ne objavi novije.

## Izvori

- METODE_RAZVOJA.md, gps-mcp-three-jobs-20270102 i navedeni moduli.
