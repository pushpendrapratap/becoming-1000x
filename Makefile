# Shortcuts for the scripts in each app's folder. `make` on its own lists them.
# Everything here can also be done by running those scripts directly.

APPS   := cadence voice-to-work chief-of-staff memory-engine overnight
SHELL  := /bin/zsh
.SHELLFLAGS := -euo pipefail -c

.PHONY: help doctor setup build test test-build-cleanup test-integration clean $(APPS)

help:
	@echo "make doctor        check that this Mac has what the apps need"
	@echo "make setup         first time on a Mac: download models, then build every app"
	@echo "make build         rebuild every app after changing code"
	@echo "make test          check build cleanup, each app and messages between apps"
	@echo "make -j3 test      the same, three at a time. Faster, but the output is mixed"
	@echo "make clean         delete intermediate build files. Keeps the apps, your data and the models"
	@echo
	@echo "One app only:      make cadence     (or $(filter-out cadence,$(APPS)))"
	@echo "                   This downloads what the app needs and builds it."

doctor:
	@scripts/doctor.sh

setup: doctor $(APPS)

# Set up one app. An app with its own setup.sh also needs packages; the rest need models and a build.
$(APPS):
	@echo "== $@"
	@if [[ -x apps/$@/setup.sh ]]; then apps/$@/setup.sh; else \
		scripts/fetch-models.sh $@; \
		if [[ -x apps/$@/build.sh ]]; then apps/$@/build.sh; fi; \
	fi

build:
	@for app in $(APPS); do if [[ -x apps/$$app/build.sh ]]; then echo "== $$app"; apps/$$app/build.sh; fi; done

test: test-build-cleanup $(addprefix test-,$(APPS)) test-integration

test-build-cleanup:
	@echo "== build cleanup"
	@tests/build-cleanup.sh

test-integration:
	@echo "== between apps"
	@tests/integration/run.sh

test-%:
	@echo "== $*"
	@apps/$*/test.sh

# Cadence runs build/study-helper, so that one file stays.
clean:
	@for folder in apps/*/build(N); do find $$folder -mindepth 1 -maxdepth 1 ! -name study-helper -exec rm -rf {} +; done
	@echo "Deleted intermediate build files"
