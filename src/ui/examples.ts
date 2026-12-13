/**
 * Demo inputs. Reference strings come from Badalova & Mayr (2026), "Manual Reference Verification Dataset
 * for Hallucinated and Suspicious Citation Detection Tools", Zenodo, doi:10.5281/zenodo.24762550 (CC BY 4.0).
 * Encoding-damaged characters in the dataset were restored for readability.
 */
export interface Example {
  id: string;
  label: string;
  blurb: string;
  text: string;
}

export const EXAMPLES: Example[] = [
  {
    id: 'neurips',
    label: 'From a NeurIPS 2025 paper',
    blurb: 'Six references from the bibliography of an accepted NeurIPS 2025 paper. Three of them do not exist.',
    text: [
      'Lorenz Kuhn, Yarin Gal, and Sebastian Farquhar. Semantic uncertainty: Linguistic invariances for uncertainty estimation in natural language generation. In International Conference on Learning Representations (ICLR), 2023',
      'Franz Aichberger, Lily Chen, and John Smith. Semantically diverse language generation. In International Conference on Learning Representations (ICLR), 2025',
      'Adina Williams, Nikita Nangia, and Samuel R. Bowman. A broad-coverage challenge corpus for sentence understanding through inference. In Proceedings of NAACL-HLT, 2018',
      'Nuo Lou and et al. Dsp: Diffusion-based span prediction for masked text modeling. arXiv preprint arXiv:2305.XXXX, 2023',
      'Balaji Lakshminarayanan, Alexander Pritzel, and Charles Blundell. Simple and scalable predictive uncertainty estimation using deep ensembles. In Advances in Neural Information Processing Systems (NeurIPS), volume 30, 2017',
      'Hugo Touvron, Thibaut Martin, Kevin Stone, Marie-Anne Lachaux, Timothée Albert, et al. Llama: Open and efficient foundation language models. arXiv preprint arXiv:2302.13971, 2023',
    ].join('\n\n'),
  },
  {
    id: 'doi',
    label: 'DOIs that point elsewhere',
    blurb: 'Real-looking DOIs from a 2026 dataset paper: one belongs to a different article, two are not registered at all.',
    text: [
      'Daina Bouquin et al. “Credit Lost: Two decades of software citation in astronomy”. In: F1000Research 9 (2020), p. 1257. doi: 10.12688/f1000research.26932.2',
      'Daniel Schindler, Benjamin Zapilko, and Frank Krüger. “SoMeSci—A 5 Star Open Data Gold Standard Knowledge Graph of Software Mentions in Scientific Articles”. In: Scientific Data 9.1 (2022), p. 212. doi: 10.1038/s41597-022-01328-8',
      'Daniel Schindler, Benjamin Zapilko, and Frank Krüger. “SoftwareKG—a knowledge graph of software mentions from biomedical literature”. In: Semantic Web 14.1 (2022), pp. 73–95. doi: 10.3233/SW-223172',
      'Arfon M. Smith, Daniel S. Katz, and Kyle E. Niemeyer. “Software citation principles”. In: PeerJ Computer Science 2 (Sept. 2016), e86. doi: 10.7717/peerj-cs.86',
    ].join('\n\n'),
  },
  {
    id: 'software',
    label: 'Models, code & datasets',
    blurb: 'Modern bibliographies cite Hugging Face models, GitHub repositories and Zenodo records that scholarly databases do not index.',
    text: [
      'COMET. (2025). cometadata/citation-parsing-lora-qwen3-0.6b. https://huggingface.co/cometadata/citation-parsing-lora-qwen3-0.6b',
      'Microsoft Corporation. (2025). MarkItDown: A Python Tool for Converting Files to Markdown. https://github.com/microsoft/markitdown',
      'Di Giambattista, C., & Heibi, I. (2025, October). OpenCitations: an open infrastructure enabling Open Research Information. https://doi.org/10.5281/zenodo.17199853',
      'Yang, A., Yang, B., Zhang, B., Hui, B., Zheng, B., Yu, B., Li, C., Liu, D., Huang, F., Wei, H., Lin, H., et al. (2025). Qwen2.5 Technical Report. arXiv preprint arXiv:2412.15115.',
      'ANSI/NISO Z39.96-2024: JATS: Journal Article Tag Suite (2024). https://www.niso.org/publications/z3996-2024-jats',
    ].join('\n\n'),
  },
];
