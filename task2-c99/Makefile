CC ?= cc
CFLAGS ?= -std=c99 -O2 -Wall -Wextra -Wpedantic
LDLIBS ?= -lm

ifeq ($(OS),Windows_NT)
    EXE := .exe
endif

.PHONY: all test clean
all: arm3$(EXE)

arm3$(EXE): main.c arm3.c arm3.h
	$(CC) $(CFLAGS) main.c arm3.c -o $@ $(LDLIBS)

test_arm3$(EXE): test_arm3.c arm3.c arm3.h
	$(CC) $(CFLAGS) test_arm3.c arm3.c -o $@ $(LDLIBS)

test: test_arm3$(EXE)
	./test_arm3$(EXE)

clean:
	$(RM) arm3$(EXE) test_arm3$(EXE)
