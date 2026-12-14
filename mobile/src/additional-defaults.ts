// Même ordre que dans api/src/defaults.ts.
export const additionalDefaults = {
  de: {
    categories: ['Sport', 'Unterhaltung', 'Strom', 'Miete', 'Kosmetik', 'Internet', 'Mobilfunk', 'Gas', 'Wasser', 'Versicherung', 'Transport', 'Streaming', 'Software'],
    'payment-methods': ['Bankkarte', 'SEPA-Lastschrift', 'SEPA-Überweisung', 'PayPal', 'Alma', 'Klarna'],
    'income-types': ['Gehalt', 'Prämie', 'Sozialleistungen', 'Rente', 'Arbeitslosengeld', 'Mieteinnahmen'],
  },
  es: {
    categories: ['Deporte', 'Ocio', 'Electricidad', 'Alquiler', 'Cosmética', 'Internet', 'Móvil', 'Gas', 'Agua', 'Seguro', 'Transporte', 'Streaming', 'Software'],
    'payment-methods': ['Tarjeta bancaria', 'Domiciliación SEPA', 'Transferencia SEPA', 'PayPal', 'Alma', 'Klarna'],
    'income-types': ['Salario', 'Prima', 'Prestaciones', 'Jubilación', 'Prestación por desempleo', 'Ingresos por alquiler'],
  },
  nl: {
    categories: ['Sport', 'Ontspanning', 'Elektriciteit', 'Huur', 'Verzorging', 'Internet', 'Mobiel', 'Gas', 'Water', 'Verzekering', 'Vervoer', 'Streaming', 'Software'],
    'payment-methods': ['Bankkaart', 'SEPA-incasso', 'SEPA-overschrijving', 'PayPal', 'Alma', 'Klarna'],
    'income-types': ['Salaris', 'Bonus', 'Uitkeringen', 'Pensioen', 'Werkloosheidsuitkering', 'Huurinkomsten'],
  },
  pt: {
    categories: ['Desporto', 'Entretenimento', 'Eletricidade', 'Renda', 'Cosmética', 'Internet', 'Telemóvel', 'Gás', 'Água', 'Seguro', 'Transportes', 'Streaming', 'Software'],
    'payment-methods': ['Cartão bancário', 'Débito direto SEPA', 'Transferência SEPA', 'PayPal', 'Alma', 'Klarna'],
    'income-types': ['Salário', 'Prémio', 'Prestações sociais', 'Pensão', 'Subsídio de desemprego', 'Rendas recebidas'],
  },
  it: {
    categories: ['Sport', 'Intrattenimento', 'Elettricità', 'Affitto', 'Cosmetica', 'Internet', 'Cellulare', 'Gas', 'Acqua', 'Assicurazione', 'Trasporti', 'Streaming', 'Software'],
    'payment-methods': ['Carta bancaria', 'Addebito diretto SEPA', 'Bonifico SEPA', 'PayPal', 'Alma', 'Klarna'],
    'income-types': ['Stipendio', 'Premio', 'Sussidi', 'Pensione', 'Indennità di disoccupazione', 'Affitti percepiti'],
  },
  pl: {
    categories: ['Sport', 'Rozrywka', 'Prąd', 'Czynsz', 'Kosmetyki', 'Internet', 'Telefon komórkowy', 'Gaz', 'Woda', 'Ubezpieczenie', 'Transport', 'Streaming', 'Oprogramowanie'],
    'payment-methods': ['Karta płatnicza', 'Polecenie zapłaty SEPA', 'Przelew SEPA', 'PayPal', 'Alma', 'Klarna'],
    'income-types': ['Wynagrodzenie', 'Premia', 'Świadczenia', 'Emerytura', 'Zasiłek dla bezrobotnych', 'Przychody z najmu'],
  },
  sv: {
    categories: ['Sport', 'Underhållning', 'El', 'Hyra', 'Kosmetika', 'Internet', 'Mobiltelefoni', 'Gas', 'Vatten', 'Försäkring', 'Transport', 'Streaming', 'Programvara'],
    'payment-methods': ['Bankkort', 'SEPA-autogiro', 'SEPA-överföring', 'PayPal', 'Alma', 'Klarna'],
    'income-types': ['Lön', 'Bonus', 'Bidrag', 'Pension', 'Arbetslöshetsersättning', 'Hyresintäkter'],
  },
  cs: {
    categories: ['Sport', 'Zábava', 'Elektřina', 'Nájem', 'Kosmetika', 'Internet', 'Mobilní telefon', 'Plyn', 'Voda', 'Pojištění', 'Doprava', 'Streamování', 'Software'],
    'payment-methods': ['Platební karta', 'SEPA inkaso', 'SEPA převod', 'PayPal', 'Alma', 'Klarna'],
    'income-types': ['Mzda', 'Prémie', 'Dávky', 'Důchod', 'Podpora v nezaměstnanosti', 'Příjmy z pronájmu'],
  },
  da: {
    categories: ['Sport', 'Underholdning', 'El', 'Husleje', 'Kosmetik', 'Internet', 'Mobiltelefoni', 'Gas', 'Vand', 'Forsikring', 'Transport', 'Streaming', 'Software'],
    'payment-methods': ['Betalingskort', 'SEPA-direkte debitering', 'SEPA-overførsel', 'PayPal', 'Alma', 'Klarna'],
    'income-types': ['Løn', 'Bonus', 'Ydelser', 'Pension', 'Dagpenge', 'Lejeindtægter'],
  },
} as const;
