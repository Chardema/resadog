import type { DisneyPageContent } from "@/lib/disney-pages/types";

export const spanishDisneyPage: DisneyPageContent = {
  locale: "es",
  bookingLocale: "es",
  metadata: {
    // Version courte de la spec (la version longue faisait 61 caractères).
    title: "Guardería de perros Disneyland Paris | La Patte Dorée",
    description:
      "Alternativa familiar a la perrera de Disneyland Paris: guardería de día (35 €) y alojamiento 24 h sin jaulas (45 €) a 10 min en coche o 2 paradas de RER A.",
    keywords: [
      "guardería perros Disneyland Paris",
      "residencia canina Disneyland Paris",
      "alternativa perrera Disneyland Paris",
      "dejar perro Disneyland Paris",
      "cuidador perros Disneyland Paris",
      "Animal Care Center Disneyland Paris",
    ],
  },
  hero: {
    credentialBadge: "Certificado de conocimientos ACACED",
    locationBadge: "Bussy-Saint-Georges · RER A (8 min) · A4 salida 12 (10 min)",
    eyebrow: "Guardería y alojamiento para perros · A 10 min de Disneyland Paris",
    title: "Guardería y alojamiento familiar para perros cerca de Disneyland Paris (sin jaulas)",
    lead: [
      "¿Visita Disneyland Paris durante el día o se aloja en un hotel cercano? Mientras disfruta de los parques, su perro pasa el día en un auténtico hogar familiar, sin estrés. Estamos en ",
      { strong: "Bussy-Saint-Georges" },
      ", a solo ",
      { strong: "2 paradas de RER A (8 minutos)" },
      " o ",
      { strong: "10 minutos en coche" },
      " de Disneyland Paris: ",
      { strong: "La Patte Dorée" },
      " ofrece un cuidado familiar sin jaulas, paseos de verdad y fotos durante todo el día.",
    ],
    primaryCta: "Ver disponibilidad y reservar",
    pricingCta: "Ver todas las tarifas",
    frenchVersion: "Voir cette page en français",
    disclaimer:
      "Servicio independiente de cuidado de mascotas, a cargo de una titular del certificado de conocimientos ACACED. Sin afiliación con Disneyland Paris.",
    photo: {
      badge: "Hogar familiar real · Sin jaulas",
      caption: "Descanso tranquilo en un salón familiar, a 10 min de Disneyland Paris",
      alt: "Cavalier King Charles durmiendo tranquilamente en un sillón en La Patte Dorée, cerca de Disneyland Paris",
    },
    photoLocation: "Bussy-Saint-Georges (77600)",
  },
  languageVersionsLabel: "Esta página en otros idiomas",
  sidebar: {
    title: "La Patte Dorée",
    subtitle: "Cuidado familiar de perros · A 10 min de los parques",
    prices: [
      { label: "Guardería de día (hasta 10 h)", value: "35 €", note: "Ideal para un día en el parque" },
      { label: "Alojamiento familiar 24 h (con noche)", value: "45 € / 24 h", note: "Ideal si se queda a los fuegos artificiales o duerme en un hotel" },
      { label: "Suplemento cachorro (menos de 1 año)", value: "+5 € / día o 24 h" },
      { label: "Descuento estancia larga (desde 14 periodos)", value: "-10 % automático" },
      { label: "Paseo o visita de 30 min", value: "15 – 16 €" },
    ],
    clockTitle: "Cómputo justo de 24 h:",
    clockText:
      "En el alojamiento, el periodo de 24 h empieza a la hora de entrega: pasar la medianoche nunca genera un día más. El precio final se calcula en línea antes de confirmar.",
    ratesLink: "Ver tarifas y condiciones",
  },
  proofPoints: [
    "Apartamento familiar 100 % sin jaulas · Una sola mascota por noche",
    "2 paradas de RER A (8 min) o 10 min en coche desde Disneyland Paris",
    "Paseos incluidos y fotos enviadas a su móvil",
    "Cuidadora con el certificado de conocimientos ACACED · Reserva segura con Stripe",
  ],
  gallery: {
    eyebrow: "Fotos reales · Hogar familiar sin jaulas",
    title: "Así es el lugar donde se queda su perro mientras visita Disneyland Paris",
    text: "Fotos reales de nuestros huéspedes en Bussy-Saint-Georges: paseos al aire libre y descanso tranquilo en casa, sin jaulas.",
    photos: [
      {
        badge: "Paseos al aire libre",
        caption: "Golden Retriever paseando al sol",
        alt: "Golden Retriever paseando al sol con La Patte Dorée cerca de Disneyland Paris",
      },
      {
        badge: "Paseos diarios",
        caption: "Paseos de verdad por la naturaleza, incluidos en la estancia",
        alt: "Paseo diario por la naturaleza con un perro alojado en La Patte Dorée cerca de Disneyland Paris",
      },
      {
        badge: "Hogar sin jaulas",
        caption: "Descanso tranquilo dentro de casa, nunca en un box ni en una jaula",
        alt: "Perro descansando tranquilamente dentro de un hogar familiar sin jaulas en La Patte Dorée",
      },
    ],
  },
  services: {
    eyebrow: "Fórmulas flexibles",
    title: "La alternativa familiar a la perrera de Disneyland Paris",
    text: "Tanto si visita Disneyland Park y Walt Disney Studios durante un día como si pasa una semana en un hotel de Val d'Europe o de Disney que no admite mascotas, nos adaptamos a sus horarios para que no tenga que volver a mitad del día.",
    items: [
      {
        title: "Guardería de día: 35 € (hasta 10 h)",
        text: "Deje a su perro por la mañana antes de la apertura y recójalo por la tarde (hasta 10 horas en total). Incluye paseos, juegos, descanso en casa y fotos.",
      },
      {
        title: "Alojamiento familiar 24 h: 45 € (de 10 a 24 h, noche incluida)",
        text: "¿Se queda a los fuegos artificiales o duerme en un hotel cercano? Por 45 € cada periodo de 24 h, su perro disfruta de un día completo de cuidados y de una noche tranquila en casa con nosotros.",
      },
      {
        title: "Estancias de varios días",
        text: "¿Viene desde España o desde otro país europeo? Su perro se queda en un ambiente familiar durante todas sus vacaciones en Disney, respetando sus rutinas y su alimentación.",
      },
      {
        title: "Visitas y paseos en su alojamiento",
        text: "¿Se aloja en un apartamento que admite mascotas en Chessy, Serris, Val d'Europe o Bussy-Saint-Georges? Podemos ir a pasear, dar de comer y mimar a su perro mientras está en los parques.",
      },
    ],
  },
  comparisonTitle: "Perrera oficial de Disneyland Paris o La Patte Dorée",
  sections: [
    {
      title: "Por qué elegir un cuidado familiar en lugar de la perrera del parque",
      body: "Muchos visitantes descubren al llegar que el Animal Care Center de Disneyland Paris es una perrera tradicional: los perros están en boxes individuales y el personal no los pasea, así que los dueños deben salir del parque durante el día para sacarlos. En La Patte Dorée, su perro se queda en un hogar tranquilo y sin jaulas, y nosotros nos encargamos de todos los paseos.",
      bullets: [
        "Sin jaulas ni boxes: su perro descansa en el sofá de nuestro apartamento y sale de paseo de verdad",
        "Paseos incluidos: puede quedarse todo el día en los parques sin salir a mediodía",
        "Para los fuegos artificiales: con el alojamiento 24 h (45 €), recoge a su perro a la mañana siguiente",
        "Fotos y mensajes durante el día para que toda la familia disfrute tranquila",
      ],
    },
    {
      title: "Fácil acceso en coche (A4) o en RER A",
      body: "Estamos en Bussy-Saint-Georges (77600), en el camino hacia Disneyland Paris. La entrega y la recogida se hacen con cita previa para que llegue a tiempo a la apertura de los parques.",
      bullets: [
        "En coche: a 10 minutos de los aparcamientos de Disneyland Paris y de los hoteles por la autopista A4 (salida 12, Bussy-Saint-Georges)",
        "En tren (RER A): la estación de Bussy-Saint-Georges está a solo 2 paradas (8 minutos) de Marne-la-Vallée Chessy, la estación de Disneyland Paris",
        "Cómodo si se aloja en Val d'Europe, Serris, Chessy, Magny-le-Hongre, Coupvray, Bailly-Romainvilliers o Villages Nature Paris",
        "Revisamos el perfil de cada perro (salud, vacunas, carácter) antes de confirmar",
      ],
    },
  ],
  areas: {
    eyebrow: "Zona de servicio",
    title: "Cerca de todos los hoteles de Disney y Val d'Europe",
    text: "Desde Bussy-Saint-Georges (77600) recibimos a los perros de visitantes alojados en toda la zona de Marne-la-Vallée y Disneyland Paris.",
    list: [
      "Disneyland Paris",
      "Bussy-Saint-Georges",
      "Marne-la-Vallée Chessy",
      "Val d'Europe",
      "Serris",
      "Montévrain",
      "Magny-le-Hongre",
      "Coupvray",
      "Bailly-Romainvilliers",
      "Villages Nature Paris",
    ],
  },
  faq: {
    title: "Preguntas frecuentes",
    items: [
      {
        question: "¿En qué se diferencia La Patte Dorée de la perrera oficial de Disneyland Paris (Animal Care Center)?",
        answer:
          "En la perrera oficial, los perros están en boxes individuales y el personal no los pasea: los dueños deben salir del parque durante el día para sacarlos. En La Patte Dorée, su perro se queda en nuestro apartamento familiar de Bussy-Saint-Georges, a 10 minutos, sin jaulas, con paseos incluidos y fotos mientras usted disfruta de los parques.",
      },
      {
        question: "¿Guardería de día (35 €) o alojamiento 24 h (45 €) para un día completo en el parque?",
        answer:
          "La guardería de día cubre hasta 10 horas en el mismo día. Si se queda hasta los fuegos artificiales (a menudo hacia las 22 h o 23 h), elija el alojamiento 24 h: su perro pasa una noche tranquila con nosotros y usted lo recoge al día siguiente. Usted elige sus horas de entrega y de recogida. Se las confirmamos en cuanto veamos su solicitud.",
      },
      {
        question: "¿A qué distancia están de Disneyland Paris y cómo se llega?",
        answer:
          "Estamos en Bussy-Saint-Georges (77600), a unos 10 minutos en coche de Disneyland Paris y de los hoteles de Disney y Val d'Europe por la autopista A4 (salida 12). En transporte público, a solo 2 paradas (8 minutos) en RER A desde la estación de Marne-la-Vallée Chessy, junto a la entrada de los parques.",
      },
      {
        question: "¿Qué documentos necesita mi perro si viene desde el extranjero?",
        answer:
          "Traiga su pasaporte europeo para animales de compañía con las vacunas al día, incluida una vacuna antirrábica válida. Revisamos esta información antes de confirmar la reserva.",
      },
      {
        question: "¿Mi perro estará en una jaula o en un box?",
        answer:
          "Nunca. El cuidado es 100 % familiar: su perro vive con nosotros en nuestro apartamento de 45 m², donde es el único huésped de la noche, y sale de paseo con regularidad. También viven con nosotros dos gatos acostumbrados a los perros, que tienen su propio espacio si hace falta.",
      },
      {
        question: "¿Puedo dejar a mi perro temprano, antes de que abran los parques?",
        answer:
          "Sí. Al reservar en línea elige las horas exactas de entrega y de recogida, para dejar a su perro antes de ir a la entrada del parque. Se las confirmamos en cuanto veamos su solicitud.",
      },
      {
        question: "¿La Patte Dorée está afiliada a Disneyland Paris?",
        answer:
          "No. La Patte Dorée es un servicio independiente de cuidado y alojamiento de mascotas en Seine-et-Marne (77), a cargo de una titular del certificado de conocimientos ACACED, sin ninguna relación con Disneyland Paris.",
      },
    ],
  },
  finalCta: {
    title: "¿Listo para disfrutar de Disneyland Paris sin preocupaciones?",
    text: "Elija sus fechas y horarios en línea, cree el perfil de su perro y reserve su estancia sin jaulas en pocos minutos.",
    button: "Ver disponibilidad y reservar",
    frenchButton: "🇫🇷 Version française",
  },
  jsonLd: {
    serviceName: "Guardería y alojamiento familiar para perros sin jaulas cerca de Disneyland Paris",
    serviceDescription:
      "Guardería de día (35 €, hasta 10 h) y alojamiento familiar 24 h sin jaulas (45 €) para perros en Bussy-Saint-Georges, a 10 minutos de Disneyland Paris. Paseos y fotos incluidos.",
    serviceType: "Guardería y alojamiento para perros cerca de Disneyland Paris",
    dayCareOffer: "Guardería de día para perros (hasta 10 horas)",
    boardingOffer: "Alojamiento familiar para perros sin jaulas (24 horas)",
    breadcrumbHome: "Inicio",
    breadcrumbPage: "Guardería de perros cerca de Disneyland Paris",
  },
};
