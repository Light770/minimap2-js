#ifndef MM_BRIDGE_H
#define MM_BRIDGE_H

#include <stddef.h>
#include <stdint.h>
#include "minimap.h"

#ifdef __cplusplus
extern "C" {
#endif

typedef enum {
	MMB_FMT_PAF  = 0,
	MMB_FMT_SAM  = 1,
	MMB_FMT_JUNC = 2,
	MMB_FMT_HITS = 3
} mmb_format_t;

typedef struct {
	const char *preset;
	int k, w, hpc, idx_no_seq, bucket_bits;
	int64_t mini_batch_size;
	int64_t batch_size;

	int max_intron_len;
	int bw, bw_long, max_gap, max_frag_len;
	int min_cnt, min_chain_score, max_chain_skip, max_chain_iter;
	int best_n;
	float pri_ratio, mask_level;
	int mask_len;

	int a, b, q, e, q2, e2, sc_ambi, transition;
	int zdrop, zdrop_inv, end_bonus, min_dp_max;
	int noncan, junc_bonus, junc_pen;
	int splice_strand; /* -1 unset, 0 none, 1 forward, 2 reverse, 3 both */
	int splice_flank;  /* -1 unset, 0 no, 1 yes */

	float mid_occ_frac;
	int mid_occ, min_mid_occ, max_mid_occ, occ_dist;
	float alt_drop, spsc_scale;

	int n_threads;
	int verbose;

	uint32_t set_flags_lo, set_flags_hi;
	uint32_t clear_flags_lo, clear_flags_hi;

	const char *junc_bed;
	const char *jump_bed;
	const char *pass1_bed;
	const char *spsc_file;
	const char *alt_file;
	const char *split_prefix;
	const char *rg_line;
} mmb_options_t;

typedef struct {
	const char *contig;
	uint32_t contig_len;
	int32_t ref_start, ref_end;
	int32_t query_start, query_end;
	int8_t strand;       /* +1 or -1 */
	int8_t trans_strand; /* +1, -1, or 0 */
	uint8_t mapq;
	uint8_t is_primary;
	int32_t score;
	int32_t mlen, blen, nm;
	int32_t read_num;    /* 1 or 2 */
	uint32_t n_cigar;
	uint32_t *cigar;
	char *cs;
	char *ds;
	char *md;
	char *paf_line;
	char *sam_line;
} mmb_hit_t;

typedef struct {
	int n_hits;
	mmb_hit_t *hits;
} mmb_hit_list_t;

typedef struct {
	int32_t k, w;
	int is_hpc;
	int has_seq;
	int is_multipart;
	uint32_t n_seq;
} mmb_meta_t;

typedef struct {
	const char *name;
	uint32_t length;
	uint32_t is_alt;
} mmb_contig_t;

typedef struct mmb_aligner_s mmb_aligner_t;

/* Callback for streaming output lines in mmb_map_files. Return 0 to continue, non-zero to abort. */
typedef int (*mmb_line_cb)(const char *line, size_t len, void *user_data);

void mmb_options_init(mmb_options_t *o);

const char *mmb_version(void);

int mmb_apply_options(const mmb_options_t *o, mm_idxopt_t *io, mm_mapopt_t *mo, char *err, size_t err_cap);

mmb_aligner_t *mmb_aligner_create_from_seqs(
	const char **seqs,
	const char **names,
	int n_seq,
	const mmb_options_t *opts,
	char *err,
	size_t err_cap
);

mmb_aligner_t *mmb_aligner_create_from_file(
	const char *ref_path,
	const char *idx_out_path,
	const mmb_options_t *opts,
	char *err,
	size_t err_cap
);

void mmb_aligner_destroy(mmb_aligner_t *a);

void mmb_aligner_get_meta(const mmb_aligner_t *a, mmb_meta_t *out);

uint32_t mmb_aligner_get_contigs(const mmb_aligner_t *a, mmb_contig_t **out);

char *mmb_aligner_get_seq(const mmb_aligner_t *a, const char *name, int start, int end, int *out_len);

int mmb_aligner_save_index(const mmb_aligner_t *a, const char *out_path, char *err, size_t err_cap);

int mmb_aligner_map(
	const mmb_aligner_t *a,
	const char *qname,
	const char *seq1, int len1, const char *qual1,
	const char *seq2, int len2, const char *qual2,
	int req_cs, /* 0=default/off, 1=short, 2=long, -1=use aligner default */
	int req_ds, /* -1=default, 0=off, 1=on */
	int req_md, /* -1=default, 0=off, 1=on */
	int req_paf_line,
	int req_sam_line,
	uint32_t extra_flags_lo,
	uint32_t extra_flags_hi,
	int max_frag_len, /* <=0 to use aligner default */
	mmb_hit_list_t *out,
	char *err,
	size_t err_cap
);

void mmb_hit_list_free(mmb_hit_list_t *list);

int mmb_map_files(
	const mmb_aligner_t *aligner, /* optional: if non-NULL and single-part, reuses index */
	const char *ref_path,         /* used when aligner is NULL or aligner->is_multipart */
	int n_query_files,
	const char **query_files,
	const mmb_options_t *opts,
	mmb_format_t format,
	const char *output_path,      /* optional: write formatted output directly to file */
	mmb_line_cb line_cb,          /* optional: stream each formatted line */
	void *user_data,
	char *err,
	size_t err_cap
);

int mmb_build_index(
	const char *ref_path,
	const char *out_path,
	const mmb_options_t *opts,
	char *err,
	size_t err_cap
);

char *mmb_revcomp(const char *seq, int len);

#ifdef __cplusplus
}
#endif

#endif /* MM_BRIDGE_H */

