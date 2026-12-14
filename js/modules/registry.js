// Registro de módulos de análise que leem o resultado da compilação.
//
// Contrato de um módulo:
//   {
//     id: 'quantitativos',            // identificador estável
//     title: 'Quantitativos',          // nome exibido
//     status: 'planejado' | 'prévia' | 'estável',
//     description: '…',
//     run(result, ctx) → { html, data } // opcional; result = saída de compilePlan() (js/app/engine.js):
//                                      //   result.model  — describe() oficial (cômodos, portas, janelas,
//                                      //                   quantitativos, lote, zonas…)
//                                      //   result.levels — describe por pavimento (planta com level)
//                                      //   result.pages  — SVG por pavimento
//                                      //   ctx.Arch      — API completa do compilador oficial
//   }
//
// Para criar um módulo: escreva js/modules/<id>.js exportando o objeto acima e
// acrescente-o à lista MODULES. A aba "Módulos" chama run() a cada compilação.

export const MODULES = [
  {
    id: 'quantitativos',
    title: 'Quantitativos',
    status: 'planejado',
    description: 'Levantamento de alvenaria (m² por espessura e material, descontando vãos), revestimentos e pisos por ambiente, esquadrias por tipo e dimensão, rodapés, forros e pintura, com exportação para planilha e vínculo a composições SINAPI.',
  },
  {
    id: 'urbanismo',
    title: 'Parâmetros urbanísticos',
    status: 'planejado',
    description: 'Verificação de taxa de ocupação, coeficiente de aproveitamento, taxa de permeabilidade, recuos e gabarito a partir do lote (site) e da implantação, com perfis por município (ex.: Plano Diretor de Goiânia) configuráveis.',
  },
  {
    id: 'plantas-automaticas',
    title: 'Geração automática de plantas',
    status: 'planejado',
    description: 'Geração de alternativas de planta (código .arch) a partir de um programa de necessidades e do lote, respeitando dimensões mínimas e restrições (keep).',
  },
  {
    id: 'complementares',
    title: 'Projetos complementares',
    status: 'planejado',
    description: 'Camadas de instalações elétricas, hidrossanitárias e estruturais derivadas da arquitetura (pontos por ambiente, prumadas, eixos e pilares).',
  },
];
